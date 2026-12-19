import { HttpClient, HttpHeaders } from '@angular/common/http';
import { computed, Injectable, inject, signal } from '@angular/core';
import { type User, UserManager, WebStorageStateStore } from 'oidc-client-ts';
import { firstValueFrom } from 'rxjs';
import {
  type AppConfigDto,
  type AppRole,
  type AuthMode,
  type DevUserDto,
  isAppConfigDto,
  type UserDto,
} from './api.models';
import { LoggerService } from './logger.service';

export const DEV_USER_SESSION_KEY = 'bar_dev_user_id';
export const DEV_USER_HEADER = 'X-Dev-User-Id';

@Injectable({
  providedIn: 'root',
})
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly logger = inject(LoggerService);

  private userManager: UserManager | null = null;
  private oidcUser: User | null = null;

  private readonly _initialized = signal(false);
  private readonly _config = signal<AppConfigDto | null>(null);
  private readonly _currentUser = signal<UserDto | null>(null);
  private readonly _devUsers = signal<DevUserDto[]>([]);
  private readonly _devUserId = signal<number | null>(this.readStoredDevUserId());
  private readonly _accessToken = signal<string | null>(null);
  private readonly _authError = signal<string | null>(null);

  readonly initialized = this._initialized.asReadonly();
  readonly config = this._config.asReadonly();
  readonly currentUser = this._currentUser.asReadonly();
  readonly devUsers = this._devUsers.asReadonly();
  readonly devUserId = this._devUserId.asReadonly();
  readonly accessToken = this._accessToken.asReadonly();
  readonly authError = this._authError.asReadonly();

  readonly authMode = computed<AuthMode | null>(() => this._config()?.authMode ?? null);
  readonly barName = computed<string>(() => this._config()?.barName || 'Bar');
  readonly isDevMode = computed<boolean>(() => this._config()?.authMode === 'dev');
  readonly isAuthenticated = computed<boolean>(() => this._currentUser() !== null);
  readonly roles = computed<readonly AppRole[]>(() => this._currentUser()?.roles ?? []);

  async initialize(): Promise<void> {
    if (this._initialized()) {
      return;
    }
    this._authError.set(null);

    try {
      const rawConfig = await firstValueFrom(this.http.get<unknown>('/api/config'));
      if (!isAppConfigDto(rawConfig)) {
        throw new Error('Ungültige Serverkonfiguration erhalten.');
      }
      this._config.set(rawConfig);

      if (rawConfig.authMode === 'zitadel') {
        await this.initializeZitadel(rawConfig);
      } else {
        await this.initializeDev();
      }
    } catch (err) {
      const message = 'Konfiguration oder Sitzung konnte nicht geladen werden.';
      this._authError.set(message);
      this.logger.error('auth', 'initialize_failed', { err });
    } finally {
      this._initialized.set(true);
    }
  }

  private async initializeZitadel(config: AppConfigDto): Promise<void> {
    const origin = window.location.origin;
    this.userManager = new UserManager({
      authority: config.zitadelIssuer,
      client_id: config.zitadelClientId,
      redirect_uri: `${origin}/auth/callback`,
      post_logout_redirect_uri: `${origin}/login`,
      response_type: 'code',
      scope: config.zitadelScope || 'openid profile email',
      automaticSilentRenew: true,
      userStore: new WebStorageStateStore({ store: window.sessionStorage }),
    });

    this.userManager.events.addUserLoaded((user) => {
      this.oidcUser = user;
      this._accessToken.set(user.access_token);
    });

    this.userManager.events.addUserUnloaded(() => {
      this.oidcUser = null;
      this._accessToken.set(null);
      this._currentUser.set(null);
    });

    const isCallbackRoute = window.location.pathname.startsWith('/auth/callback');
    if (isCallbackRoute) {
      return;
    }

    const existing = await this.userManager.getUser();
    if (existing && !existing.expired) {
      this.oidcUser = existing;
      this._accessToken.set(existing.access_token);
      await this.refreshProfile();
    } else if (existing?.expired) {
      try {
        const renewed = await this.userManager.signinSilent();
        if (renewed) {
          this.oidcUser = renewed;
          this._accessToken.set(renewed.access_token);
          await this.refreshProfile();
        }
      } catch (err) {
        this.logger.warn('auth', 'silent_renew_failed', { err });
        await this.userManager.removeUser();
        this._accessToken.set(null);
        this._currentUser.set(null);
      }
    }
  }

  private async initializeDev(): Promise<void> {
    try {
      const users = await firstValueFrom(this.http.get<DevUserDto[]>('/api/dev/users'));
      this._devUsers.set(Array.isArray(users) ? users : []);
    } catch (err) {
      this.logger.warn('auth', 'dev_users_fetch_failed', { err });
      this._devUsers.set([]);
    }

    const storedId = this._devUserId();
    if (storedId !== null) {
      const ok = await this.refreshProfile();
      if (!ok) {
        this.clearDevUserSelection();
      }
    }
  }

  async login(): Promise<void> {
    if (this.authMode() !== 'zitadel') {
      return;
    }
    if (!this.userManager) {
      this._authError.set('Anmeldedienst ist nicht initialisiert.');
      return;
    }
    await this.userManager.signinRedirect();
  }

  async handleCallback(): Promise<boolean> {
    if (!this.userManager) {
      await this.initialize();
    }
    if (!this.userManager) {
      this._authError.set('OIDC-Callback konnte nicht verarbeitet werden.');
      return false;
    }
    try {
      const user = await this.userManager.signinRedirectCallback();
      this.oidcUser = user;
      this._accessToken.set(user.access_token);
      const ok = await this.refreshProfile();
      if (!ok) {
        this._authError.set('Benutzerprofil konnte nicht geladen werden.');
      }
      return ok;
    } catch (err) {
      this.logger.error('auth', 'oidc_callback_failed', { err });
      this._authError.set('Anmeldung fehlgeschlagen. Bitte erneut versuchen.');
      return false;
    }
  }

  async switchDevUser(userId: number): Promise<boolean> {
    if (!Number.isInteger(userId) || userId <= 0) {
      return false;
    }
    this._devUserId.set(userId);
    this.storeDevUserId(userId);
    this._authError.set(null);

    const ok = await this.refreshProfile();
    if (!ok) {
      this.clearDevUserSelection();
      this._authError.set('Dev-Benutzer konnte nicht geladen werden.');
    }
    return ok;
  }

  async refreshProfile(): Promise<boolean> {
    try {
      let headers = new HttpHeaders();
      if (this.authMode() === 'zitadel') {
        const token = this.getAccessToken();
        if (!token) {
          this._currentUser.set(null);
          return false;
        }
        headers = headers.set('Authorization', `Bearer ${token}`);
      } else if (this.authMode() === 'dev') {
        const id = this._devUserId();
        if (id === null) {
          this._currentUser.set(null);
          return false;
        }
        headers = headers.set(DEV_USER_HEADER, String(id));
      } else {
        return false;
      }

      const profile = await firstValueFrom(this.http.get<UserDto>('/api/me', { headers }));
      this._currentUser.set(profile);
      this._authError.set(null);
      return true;
    } catch (err) {
      this.logger.warn('auth', 'profile_refresh_failed', { err });
      this._currentUser.set(null);
      return false;
    }
  }

  async logout(): Promise<void> {
    this._currentUser.set(null);
    this._accessToken.set(null);

    if (this.authMode() === 'zitadel' && this.userManager) {
      try {
        await this.userManager.signoutRedirect();
      } catch (err) {
        this.logger.warn('auth', 'signout_redirect_failed', { err });
        await this.userManager.removeUser();
      }
      return;
    }

    this.clearDevUserSelection();
  }

  getAccessToken(): string | null {
    return this.oidcUser?.access_token ?? this._accessToken();
  }

  hasRole(role: AppRole): boolean {
    return this.roles().includes(role);
  }

  hasAnyRole(...roles: AppRole[]): boolean {
    const current = this.roles();
    return roles.some((r) => current.includes(r));
  }

  isPendingOnly(): boolean {
    const current = this.roles();
    return (
      current.includes('pending') &&
      !current.some(
        (r) =>
          r === 'member' ||
          r === 'smarthome' ||
          r === 'treasurer' ||
          r === 'kiosk' ||
          r === 'admin',
      )
    );
  }

  isKioskOnly(): boolean {
    const current = this.roles();
    return (
      current.includes('kiosk') &&
      !current.some(
        (r) => r === 'member' || r === 'smarthome' || r === 'treasurer' || r === 'admin',
      )
    );
  }

  defaultRouteForCurrentUser(): string {
    if (!this.isAuthenticated()) {
      return '/login';
    }
    if (this.isPendingOnly()) {
      return '/pending';
    }
    if (this.isKioskOnly()) {
      return '/kiosk';
    }
    return '/dashboard';
  }

  // Test helper for deterministic state injection without real HTTP calls.
  setStateForTesting(state: {
    config?: AppConfigDto | null;
    user?: UserDto | null;
    token?: string | null;
    devUserId?: number | null;
  }): void {
    if (state.config !== undefined) {
      this._config.set(state.config);
    }
    if (state.user !== undefined) {
      this._currentUser.set(state.user);
    }
    if (state.token !== undefined) {
      this._accessToken.set(state.token);
    }
    if (state.devUserId !== undefined) {
      this._devUserId.set(state.devUserId);
    }
    this._initialized.set(true);
  }

  private clearDevUserSelection(): void {
    this._devUserId.set(null);
    this._currentUser.set(null);
    try {
      sessionStorage.removeItem(DEV_USER_SESSION_KEY);
    } catch {
      // Ignore storage errors.
    }
  }

  private readStoredDevUserId(): number | null {
    try {
      const raw = sessionStorage.getItem(DEV_USER_SESSION_KEY);
      if (!raw) {
        return null;
      }
      const parsed = Number(raw);
      return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
    } catch {
      return null;
    }
  }

  private storeDevUserId(userId: number): void {
    try {
      sessionStorage.setItem(DEV_USER_SESSION_KEY, String(userId));
    } catch {
      // Ignore storage errors.
    }
  }
}
