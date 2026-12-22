import { HttpClient, HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { computed, Injectable, InjectionToken, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import {
  type AppConfigDto,
  type AppRole,
  type AuthMode,
  type DevUserDto,
  type IdpProvider,
  isApiErrorDto,
  isAppConfigDto,
  isIdpStartResponse,
  isRecord,
  isUserDto,
  type RegisterAccountRequest,
  type UserDto,
} from './api.models';
import { LoggerService } from './logger.service';
import {
  assertionToJson,
  toRequestOptions,
  WEBAUTHN,
  WebAuthnFormatError,
  webAuthnErrorMessage,
} from './webauthn';

export const DEV_USER_SESSION_KEY = 'bar_dev_user_id';
export const DEV_USER_HEADER = 'X-Dev-User-Id';
export const PASSKEY_IDENTIFIER_KEY = 'bar_passkey_identifier';

export const EXTERNAL_NAVIGATOR = new InjectionToken<(url: string) => void>('EXTERNAL_NAVIGATOR', {
  providedIn: 'root',
  factory: () => (url: string) => window.location.assign(url),
});

function isLocalhostOrigin(origin: string): boolean {
  try {
    const parsed = new URL(origin);
    return parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1';
  } catch {
    return false;
  }
}

export function parseSafeRedirectUrl(
  rawUrl: string,
  currentOrigin = window.location.origin,
): URL | null {
  if (!rawUrl) {
    return null;
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }
  if (parsed.username || parsed.password) {
    return null;
  }
  if (parsed.protocol === 'https:') {
    return parsed;
  }
  if (
    parsed.protocol === 'http:' &&
    isLocalhostOrigin(currentOrigin) &&
    (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
  ) {
    return parsed;
  }
  return null;
}

export function extractBackendErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof HttpErrorResponse) {
    if (isApiErrorDto(err.error) && err.error.message.trim().length > 0) {
      return err.error.message.trim();
    }
    if (
      typeof err.error === 'object' &&
      err.error !== null &&
      'message' in err.error &&
      typeof (err.error as Record<string, unknown>)['message'] === 'string'
    ) {
      const msg = ((err.error as Record<string, unknown>)['message'] as string).trim();
      if (msg.length > 0) {
        return msg;
      }
    }
  }
  return fallback;
}

function passkeyFallbackForStatus(status: number | undefined): string {
  if (status === 429) {
    return 'Zu viele Anmeldeversuche. Bitte warte kurz und versuche es erneut.';
  }
  if (status === 0 || (status !== undefined && status >= 500)) {
    return 'Anmeldedienst derzeit nicht erreichbar.';
  }
  return 'Anmeldung mit Passkey nicht möglich.';
}

function loginFallbackForStatus(status: number | undefined): string {
  switch (status) {
    case 400:
    case 401:
      return 'E-Mail, Benutzername oder Passwort ist ungültig.';
    case 429:
      return 'Zu viele Anmeldeversuche. Bitte warte kurz und versuche es erneut.';
    case 503:
      return 'Der Anmeldedienst ist aktuell nicht erreichbar. Bitte später erneut versuchen.';
    default:
      return 'Anmeldung fehlgeschlagen. Bitte erneut versuchen.';
  }
}

function registerFallbackForStatus(status: number | undefined): string {
  switch (status) {
    case 400:
      return 'Bitte überprüfe deine Eingaben.';
    case 409:
      return 'Ein Konto mit dieser E-Mail-Adresse existiert bereits.';
    case 429:
      return 'Zu viele Registrierungsversuche. Bitte warte kurz und versuche es erneut.';
    case 503:
      return 'Die Registrierung ist aktuell nicht verfügbar. Bitte später erneut versuchen.';
    default:
      return 'Registrierung fehlgeschlagen. Bitte erneut versuchen.';
  }
}

@Injectable({
  providedIn: 'root',
})
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly logger = inject(LoggerService);
  private readonly navigateExternal = inject(EXTERNAL_NAVIGATOR);
  private readonly webAuthn = inject(WEBAUTHN);

  private readonly _initialized = signal(false);
  private readonly _config = signal<AppConfigDto | null>(null);
  private readonly _currentUser = signal<UserDto | null>(null);
  private readonly _devUsers = signal<DevUserDto[]>([]);
  private readonly _devUserId = signal<number | null>(this.readStoredDevUserId());
  private readonly _authError = signal<string | null>(null);

  readonly initialized = this._initialized.asReadonly();
  readonly config = this._config.asReadonly();
  readonly currentUser = this._currentUser.asReadonly();
  readonly devUsers = this._devUsers.asReadonly();
  readonly devUserId = this._devUserId.asReadonly();
  readonly authError = this._authError.asReadonly();

  readonly authMode = computed<AuthMode | null>(() => this._config()?.authMode ?? null);
  readonly barName = computed<string>(() => this._config()?.barName || 'Bar');
  readonly isDevMode = computed<boolean>(() => this._config()?.authMode === 'dev');
  readonly isAuthenticated = computed<boolean>(() => this._currentUser() !== null);
  readonly roles = computed<readonly AppRole[]>(() => this._currentUser()?.roles ?? []);
  readonly passwordLoginEnabled = computed<boolean>(
    () => this._config()?.passwordLoginEnabled ?? false,
  );
  readonly registrationEnabled = computed<boolean>(
    () => this._config()?.registrationEnabled ?? false,
  );
  readonly googleLoginEnabled = computed<boolean>(
    () => this._config()?.googleLoginEnabled ?? false,
  );

  /** Server allows passkeys and this browser can use them (secure context + WebAuthn API). */
  readonly passkeyLoginEnabled = computed<boolean>(
    () => (this._config()?.passkeyLoginEnabled ?? false) && this.webAuthn.supported(),
  );

  async initialize(): Promise<void> {
    if (this._initialized()) {
      return;
    }
    this._authError.set(null);

    try {
      const rawConfig = await firstValueFrom(
        this.http.get<unknown>('/api/config', { withCredentials: true }),
      );
      if (!isAppConfigDto(rawConfig)) {
        throw new Error('Ungültige Serverkonfiguration erhalten.');
      }
      this._config.set(rawConfig);

      if (rawConfig.authMode === 'zitadel') {
        await this.initializeZitadel();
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

  private async initializeZitadel(): Promise<void> {
    await this.refreshProfile();
  }

  private async initializeDev(): Promise<void> {
    try {
      const users = await firstValueFrom(
        this.http.get<DevUserDto[]>('/api/dev/users', { withCredentials: true }),
      );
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

  async loginWithPassword(identifier: string, password: string): Promise<boolean> {
    const trimmedIdentifier = identifier.trim();
    if (!trimmedIdentifier || password.length === 0) {
      this._authError.set('Bitte gib E-Mail/Benutzername und Passwort ein.');
      return false;
    }

    this._authError.set(null);
    try {
      const rawUser = await firstValueFrom(
        this.http.post<unknown>(
          '/api/auth/login',
          { identifier: trimmedIdentifier, password },
          { withCredentials: true },
        ),
      );
      if (!isUserDto(rawUser)) {
        this._authError.set('Ungültige Antwort vom Anmeldedienst erhalten.');
        this.logger.warn('auth', 'password_login_invalid_payload');
        return false;
      }
      this._currentUser.set(rawUser);
      this._authError.set(null);
      return true;
    } catch (err) {
      const status = err instanceof HttpErrorResponse ? err.status : undefined;
      this.logger.warn('auth', 'password_login_failed', { status });
      this._authError.set(extractBackendErrorMessage(err, loginFallbackForStatus(status)));
      return false;
    }
  }

  async register(input: RegisterAccountRequest): Promise<boolean> {
    const firstName = input.firstName.trim();
    const lastName = input.lastName.trim();
    const email = input.email.trim();
    const password = input.password;

    if (!firstName || !lastName || !email || password.length < 8) {
      this._authError.set('Bitte fülle alle Pflichtfelder korrekt aus.');
      return false;
    }

    this._authError.set(null);
    try {
      const rawUser = await firstValueFrom(
        this.http.post<unknown>(
          '/api/auth/register',
          { givenName: firstName, familyName: lastName, email, password },
          { withCredentials: true },
        ),
      );
      if (!isUserDto(rawUser)) {
        this._authError.set('Ungültige Antwort vom Anmeldedienst erhalten.');
        this.logger.warn('auth', 'register_invalid_payload');
        return false;
      }
      this._currentUser.set(rawUser);
      this._authError.set(null);
      return true;
    } catch (err) {
      const status = err instanceof HttpErrorResponse ? err.status : undefined;
      this.logger.warn('auth', 'register_failed', { status });
      this._authError.set(extractBackendErrorMessage(err, registerFallbackForStatus(status)));
      return false;
    }
  }

  async loginWithPasskey(identifier: string): Promise<boolean> {
    const trimmedIdentifier = identifier.trim();
    if (!trimmedIdentifier) {
      this._authError.set('Bitte gib deine E-Mail-Adresse oder deinen Benutzernamen ein.');
      return false;
    }
    if (!this.passkeyLoginEnabled()) {
      this._authError.set('Passkeys sind in diesem Browser nicht verfügbar.');
      return false;
    }

    this._authError.set(null);
    let started: unknown;
    try {
      started = await firstValueFrom(
        this.http.post<unknown>(
          '/api/auth/passkey/login/start',
          { identifier: trimmedIdentifier },
          { withCredentials: true },
        ),
      );
    } catch (err) {
      const status = err instanceof HttpErrorResponse ? err.status : undefined;
      this.logger.warn('auth', 'passkey_login_start_failed', { status });
      this._authError.set(extractBackendErrorMessage(err, passkeyFallbackForStatus(status)));
      return false;
    }

    let credential: Record<string, unknown>;
    try {
      const options = toRequestOptions(isRecord(started) ? started['publicKey'] : undefined);
      credential = assertionToJson(await this.webAuthn.get(options));
    } catch (err) {
      this.logger.warn('auth', 'passkey_login_browser_failed', {
        reason:
          err instanceof WebAuthnFormatError
            ? 'format'
            : err instanceof Error
              ? err.name
              : 'unknown',
      });
      this._authError.set(
        err instanceof WebAuthnFormatError
          ? 'Ungültige Antwort vom Anmeldedienst erhalten.'
          : webAuthnErrorMessage(err),
      );
      return false;
    }

    try {
      const rawUser = await firstValueFrom(
        this.http.post<unknown>(
          '/api/auth/passkey/login/finish',
          { credential },
          { withCredentials: true },
        ),
      );
      if (!isUserDto(rawUser)) {
        this._authError.set('Ungültige Antwort vom Anmeldedienst erhalten.');
        this.logger.warn('auth', 'passkey_login_invalid_payload');
        return false;
      }
      this._currentUser.set(rawUser);
      this.rememberPasskeyIdentifier(trimmedIdentifier);
      return true;
    } catch (err) {
      const status = err instanceof HttpErrorResponse ? err.status : undefined;
      this.logger.warn('auth', 'passkey_login_finish_failed', { status });
      this._authError.set(extractBackendErrorMessage(err, passkeyFallbackForStatus(status)));
      return false;
    }
  }

  /** Last identifier used with a passkey on this device, so the login form can prefill it. */
  lastPasskeyIdentifier(): string {
    try {
      return localStorage.getItem(PASSKEY_IDENTIFIER_KEY) ?? '';
    } catch {
      return '';
    }
  }

  rememberPasskeyIdentifier(identifier: string): void {
    try {
      localStorage.setItem(PASSKEY_IDENTIFIER_KEY, identifier.trim());
    } catch {
      // Storage may be unavailable (private mode); prefill is only a convenience.
    }
  }

  async startIdpLogin(provider: IdpProvider): Promise<boolean> {
    if (provider !== 'google') {
      this._authError.set('Unbekannter Anmeldeanbieter.');
      return false;
    }

    this._authError.set(null);
    try {
      const raw = await firstValueFrom(
        this.http.post<unknown>('/api/auth/idp/start', { provider }, { withCredentials: true }),
      );
      if (!isIdpStartResponse(raw)) {
        this._authError.set('Anmeldung über den Anbieter konnte nicht gestartet werden.');
        this.logger.warn('auth', 'idp_start_invalid_payload', { provider });
        return false;
      }
      const parsed = parseSafeRedirectUrl(raw.authUrl);
      if (!parsed) {
        this._authError.set('Ungültige Weiterleitungs-URL vom Anmeldedienst erhalten.');
        this.logger.warn('auth', 'idp_start_unsafe_redirect_url', { provider });
        return false;
      }
      this.navigateExternal(parsed.toString());
      return true;
    } catch (err) {
      const status = err instanceof HttpErrorResponse ? err.status : undefined;
      this.logger.warn('auth', 'idp_start_failed', { provider, status });
      this._authError.set(
        extractBackendErrorMessage(
          err,
          'Anmeldung über den Anbieter konnte nicht gestartet werden.',
        ),
      );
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
      const mode = this.authMode();
      if (mode === 'dev') {
        const id = this._devUserId();
        if (id === null) {
          this._currentUser.set(null);
          return false;
        }
        headers = headers.set(DEV_USER_HEADER, String(id));
      } else if (mode !== 'zitadel') {
        return false;
      }

      const rawProfile = await firstValueFrom(
        this.http.get<unknown>('/api/me', { headers, withCredentials: true }),
      );
      if (!isUserDto(rawProfile)) {
        this.logger.warn('auth', 'profile_invalid_payload');
        this._currentUser.set(null);
        return false;
      }
      this._currentUser.set(rawProfile);
      this._authError.set(null);
      return true;
    } catch (err) {
      this._currentUser.set(null);
      if (err instanceof HttpErrorResponse && err.status === 401) {
        this.logger.debug('auth', 'profile_unauthenticated');
        return false;
      }
      this.logger.warn('auth', 'profile_refresh_failed', { err });
      return false;
    }
  }

  async logout(): Promise<void> {
    this._currentUser.set(null);
    this._authError.set(null);

    if (this.authMode() === 'zitadel') {
      try {
        await firstValueFrom(
          this.http.post<void>('/api/auth/logout', {}, { withCredentials: true }),
        );
      } catch (err) {
        this.logger.warn('auth', 'logout_request_failed', { err });
      }
      return;
    }

    this.clearDevUserSelection();
  }

  clearAuthError(): void {
    this._authError.set(null);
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
    devUsers?: DevUserDto[];
    authError?: string | null;
  }): void {
    if (state.config !== undefined) {
      this._config.set(state.config);
    }
    if (state.user !== undefined) {
      this._currentUser.set(state.user);
    }
    if (state.devUserId !== undefined) {
      this._devUserId.set(state.devUserId);
    }
    if (state.devUsers !== undefined) {
      this._devUsers.set(state.devUsers);
    }
    if (state.authError !== undefined) {
      this._authError.set(state.authError);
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
