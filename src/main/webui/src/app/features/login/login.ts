import { Component, computed, inject, type OnInit, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import {
  ChevronRight,
  Eye,
  EyeOff,
  Fingerprint,
  LoaderCircle,
  LucideAngularModule,
  Search,
  X,
} from 'lucide-angular';
import type { IdpProvider } from '../../core/api.models';
import { AuthService } from '../../core/auth.service';
import {
  ZAlertComponent,
  ZAvatarComponent,
  ZBadgeComponent,
  ZButtonComponent,
  ZCardComponent,
  ZCardContentDirective,
  ZCardDescriptionDirective,
  ZCardHeaderDirective,
  ZCardTitleDirective,
  ZEmptyComponent,
  ZInputDirective,
  ZPaginationComponent,
  type ZTabItem,
  ZTabsComponent,
} from '../../shared/components';

const DEV_USERS_PAGE_SIZE = 6;
const MIN_PASSWORD_LENGTH = 8;
const BASIC_EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export type LoginTab = 'dev' | 'login' | 'register';

export function mapAuthErrorCode(code: string | null): string | null {
  if (!code || code.trim().length === 0) {
    return null;
  }
  switch (code.trim()) {
    case 'idp_failed':
      return 'Anmeldung über den Anbieter fehlgeschlagen. Bitte erneut versuchen.';
    case 'account_exists':
      return 'Ein Konto mit dieser E-Mail existiert bereits. Bitte melde dich mit E-Mail und Passwort an.';
    case 'invalid_state':
      return 'Die Anmeldesitzung ist abgelaufen. Bitte starte die Anmeldung erneut.';
    case 'cancelled':
      return 'Anmeldung abgebrochen.';
    default:
      return 'Anmeldung fehlgeschlagen. Bitte erneut versuchen.';
  }
}

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [
    LucideAngularModule,
    ZAlertComponent,
    ZAvatarComponent,
    ZBadgeComponent,
    ZButtonComponent,
    ZCardComponent,
    ZCardContentDirective,
    ZCardDescriptionDirective,
    ZCardHeaderDirective,
    ZCardTitleDirective,
    ZEmptyComponent,
    ZInputDirective,
    ZPaginationComponent,
    ZTabsComponent,
  ],
  template: `
    <div class="min-h-screen flex items-center justify-center bg-[var(--bg)] px-4 py-10">
      <z-card [padded]="false" class="w-full max-w-[420px]">
        <div z-card-header class="items-center px-6 pt-7 pb-5 text-center">
          <img
            src="icons/icon-180x180.png"
            alt="Die Bar"
            width="56"
            height="56"
            class="mb-3 h-14 w-14 rounded-xl border border-[var(--border)] shadow-sm"
          />

          <h1 z-card-title class="text-[22px] font-semibold tracking-tight">
            {{ auth.barName() }}
          </h1>
          <p z-card-description class="text-[13px]">
            {{ subtitle() }}
          </p>
        </div>

        <div z-card-content class="space-y-5 px-6 pb-7">
          @if (tabs().length > 0) {
            <z-tabs [items]="tabs()" [value]="effectiveTab()" (valueChange)="onTabChange($event)" />
          }

          @if (displayedError(); as error) {
            <z-alert variant="destructive" data-testid="auth-error-alert">{{ error }}</z-alert>
          }

          @if (effectiveTab() === 'dev') {
            @if (auth.devUsers().length === 0) {
              <z-empty
                title="Keine Dev-Benutzer gefunden"
                description="Es sind aktuell keine lokalen Entwicklerkonten verfügbar."
              />
            } @else {
              @if (auth.devUsers().length > devUsersPageSize) {
                <div class="relative">
                  <span
                    aria-hidden="true"
                    class="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 inline-flex text-[var(--text-muted)]"
                  >
                    <lucide-icon [img]="searchIcon" [size]="16" />
                  </span>
                  <input
                    z-input
                    type="search"
                    data-testid="dev-user-search"
                    aria-label="Entwicklerkonto suchen"
                    placeholder="Konto oder Rolle suchen…"
                    class="min-h-[38px] pl-9 pr-9 text-[13px]"
                    [value]="devSearch()"
                    (input)="onDevSearchChange($any($event.target).value)"
                  />
                  @if (devSearch().length > 0) {
                    <button
                      type="button"
                      data-testid="dev-user-search-clear"
                      aria-label="Suche löschen"
                      (click)="clearDevSearch()"
                      class="absolute right-1.5 top-1/2 -translate-y-1/2 flex h-7 w-7 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)] cursor-pointer"
                    >
                      <lucide-icon [img]="clearIcon" [size]="14" />
                    </button>
                  }
                </div>
              }

              @if (filteredDevUsers().length === 0) {
                <z-empty
                  title="Keine Konten gefunden"
                  [description]="'Kein Konto für „' + devSearch().trim() + '“ gefunden.'"
                />
              } @else {
                <div class="space-y-2">
                  @for (user of paginatedDevUsers(); track user.id) {
                    <button
                      type="button"
                      [disabled]="busy()"
                      (click)="selectDevUser(user.id)"
                      class="flex w-full min-h-[56px] items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-left transition-colors hover:bg-[var(--surface-muted)]/70 active:scale-[0.99] disabled:opacity-50 cursor-pointer"
                    >
                      <div class="flex min-w-0 items-center gap-3">
                        <z-avatar
                          [name]="user.displayName"
                          [color]="user.avatarColor"
                          size="md"
                        />
                        <div class="min-w-0">
                          <p class="truncate text-[14px] font-semibold text-[var(--text)]">
                            {{ user.displayName }}
                          </p>
                          <div class="mt-0.5 flex flex-wrap gap-1">
                            @for (role of user.roles; track role) {
                              <z-badge variant="secondary">{{ role }}</z-badge>
                            }
                          </div>
                        </div>
                      </div>
                      <lucide-icon
                        [img]="chevronIcon"
                        [size]="17"
                        class="shrink-0 text-[var(--text-muted)]"
                      />
                    </button>
                  }
                </div>

                <z-pagination
                  data-testid="dev-users-pagination"
                  [totalItems]="filteredDevUsers().length"
                  [pageSize]="devUsersPageSize"
                  [(page)]="devUsersPage"
                  itemLabel="Konten"
                />
              }
            }
          } @else if (effectiveTab() === 'login' && quickPasskey()) {
            <div class="space-y-3 text-center" data-testid="login-passkey-quick-view">
              <button
                z-button
                type="button"
                class="w-full min-h-[48px] bg-[var(--accent)] text-[var(--accent-foreground)]"
                data-testid="login-passkey-quick"
                [disabled]="busy()"
                (click)="loginWithPasskey()"
              >
                @if (busy()) {
                  <lucide-icon [img]="spinnerIcon" [size]="18" class="animate-spin" />
                } @else {
                  <lucide-icon [img]="fingerprintIcon" [size]="18" />
                }
                <span>Mit Face ID / Fingerabdruck anmelden</span>
              </button>
              <p class="truncate text-[13px] text-[var(--text-muted)]">
                als <span class="font-medium text-[var(--text)]">{{ rememberedIdentifier() }}</span>
              </p>
              <button
                type="button"
                class="text-[13px] text-[var(--text-muted)] underline underline-offset-2 hover:text-[var(--text)] cursor-pointer disabled:opacity-50"
                data-testid="login-other-account"
                [disabled]="busy()"
                (click)="useOtherAccount()"
              >
                Anderer Account oder Passwort
              </button>
            </div>
          } @else {
            @if (auth.isDevMode()) {
              <z-alert data-testid="dev-preview-notice">
                Vorschau: Im Produktivbetrieb (APP_AUTH_MODE=zitadel) erfolgt die Anmeldung direkt
                über die Zitadel Session API v2 inkl. Google.
              </z-alert>
            }

            @if (showSocialSection()) {
              <div class="space-y-2.5">
                @if (showGoogleButton()) {
                  <button
                    z-button
                    variant="outline"
                    type="button"
                    class="w-full"
                    data-testid="login-google-btn"
                    [disabled]="busy() || auth.isDevMode()"
                    (click)="loginWithIdp('google')"
                  >
                    <svg aria-hidden="true" viewBox="0 0 24 24" class="h-4 w-4 shrink-0">
                      <path
                        fill="#4285F4"
                        d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
                      />
                      <path
                        fill="#34A853"
                        d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 0 0 0 10.76l3.98-3.09z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
                      />
                    </svg>
                    <span>Mit Google fortfahren</span>
                  </button>
                }
              </div>
            }

            @if (showSocialSection() && showEmailForm()) {
              <div class="relative">
                <div class="absolute inset-0 flex items-center" aria-hidden="true">
                  <span class="w-full border-t border-[var(--border)]"></span>
                </div>
                <div class="relative flex justify-center">
                  <span
                    class="bg-[var(--surface)] px-3 text-[11px] uppercase tracking-wider text-[var(--text-muted)]"
                  >
                    Oder mit E-Mail
                  </span>
                </div>
              </div>
            }

            @if (effectiveTab() === 'login') {
              @if (showPasswordLogin()) {
                <form class="space-y-4" (submit)="submitLogin($event)" novalidate>
                  <div>
                    <label
                      for="login-identifier"
                      class="mb-1.5 block text-[13px] font-medium text-[var(--text)]"
                    >
                      E-Mail oder Benutzername
                    </label>
                    <input
                      z-input
                      id="login-identifier"
                      type="text"
                      autocomplete="username"
                      placeholder="name@beispiel.de"
                      data-testid="login-identifier"
                      [value]="loginIdentifier()"
                      (input)="loginIdentifier.set($any($event.target).value)"
                      [disabled]="busy() || auth.isDevMode()"
                    />
                  </div>

                  <div>
                    <label
                      for="login-password"
                      class="mb-1.5 block text-[13px] font-medium text-[var(--text)]"
                    >
                      Passwort
                    </label>
                    <div class="relative">
                      <input
                        z-input
                        id="login-password"
                        [type]="showLoginPassword() ? 'text' : 'password'"
                        autocomplete="current-password"
                        placeholder="••••••••"
                        class="pr-10"
                        data-testid="login-password"
                        [value]="loginPassword()"
                        (input)="loginPassword.set($any($event.target).value)"
                        [disabled]="busy() || auth.isDevMode()"
                      />
                      <button
                        type="button"
                        data-testid="login-password-toggle"
                        [attr.aria-label]="
                          showLoginPassword() ? 'Passwort verbergen' : 'Passwort anzeigen'
                        "
                        [attr.aria-pressed]="showLoginPassword()"
                        [disabled]="busy() || auth.isDevMode()"
                        (click)="toggleLoginPasswordVisibility()"
                        class="absolute right-1.5 top-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)] disabled:opacity-50 cursor-pointer"
                      >
                        <lucide-icon
                          [img]="showLoginPassword() ? eyeOffIcon : eyeIcon"
                          [size]="16"
                        />
                      </button>
                    </div>
                  </div>

                  <button
                    z-button
                    type="submit"
                    class="w-full bg-[var(--accent)] text-[var(--accent-foreground)]"
                    data-testid="login-submit"
                    [disabled]="busy() || auth.isDevMode()"
                  >
                    @if (busy()) {
                      <lucide-icon [img]="spinnerIcon" [size]="17" class="animate-spin" />
                      <span>Anmelden…</span>
                    } @else {
                      <span>Anmelden</span>
                    }
                  </button>

                  @if (showPasskeyLogin()) {
                    <button
                      z-button
                      variant="outline"
                      type="button"
                      class="w-full"
                      data-testid="login-passkey-btn"
                      [disabled]="busy()"
                      (click)="loginWithPasskey()"
                    >
                      <lucide-icon [img]="fingerprintIcon" [size]="17" />
                      <span>Mit Face ID / Fingerabdruck</span>
                    </button>
                  }
                </form>
              } @else if (!showSocialSection()) {
                <z-alert variant="warning">
                  Aktuell ist keine Anmeldemethode aktiviert. Bitte kontaktiere einen Administrator.
                </z-alert>
              }
            } @else {
              <form class="space-y-4" (submit)="submitRegister($event)" novalidate>
                <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      for="register-first-name"
                      class="mb-1.5 block text-[13px] font-medium text-[var(--text)]"
                    >
                      Vorname
                    </label>
                    <input
                      z-input
                      id="register-first-name"
                      type="text"
                      autocomplete="given-name"
                      placeholder="Max"
                      data-testid="register-first-name"
                      [value]="registerFirstName()"
                      (input)="registerFirstName.set($any($event.target).value)"
                      [disabled]="busy() || auth.isDevMode()"
                    />
                  </div>

                  <div>
                    <label
                      for="register-last-name"
                      class="mb-1.5 block text-[13px] font-medium text-[var(--text)]"
                    >
                      Nachname
                    </label>
                    <input
                      z-input
                      id="register-last-name"
                      type="text"
                      autocomplete="family-name"
                      placeholder="Mustermann"
                      data-testid="register-last-name"
                      [value]="registerLastName()"
                      (input)="registerLastName.set($any($event.target).value)"
                      [disabled]="busy() || auth.isDevMode()"
                    />
                  </div>
                </div>

                <div>
                  <label
                    for="register-email"
                    class="mb-1.5 block text-[13px] font-medium text-[var(--text)]"
                  >
                    E-Mail
                  </label>
                  <input
                    z-input
                    id="register-email"
                    type="email"
                    autocomplete="email"
                    placeholder="name@beispiel.de"
                    data-testid="register-email"
                    [value]="registerEmail()"
                    (input)="registerEmail.set($any($event.target).value)"
                    [disabled]="busy() || auth.isDevMode()"
                  />
                </div>

                <div>
                  <label
                    for="register-password"
                    class="mb-1.5 block text-[13px] font-medium text-[var(--text)]"
                  >
                    Passwort
                  </label>
                  <div class="relative">
                    <input
                      z-input
                      id="register-password"
                      [type]="showRegisterPassword() ? 'text' : 'password'"
                      autocomplete="new-password"
                      placeholder="Mind. 8 Zeichen"
                      class="pr-10"
                      data-testid="register-password"
                      [value]="registerPassword()"
                      (input)="registerPassword.set($any($event.target).value)"
                      [disabled]="busy() || auth.isDevMode()"
                    />
                    <button
                      type="button"
                      data-testid="register-password-toggle"
                      [attr.aria-label]="
                        showRegisterPassword() ? 'Passwort verbergen' : 'Passwort anzeigen'
                      "
                      [attr.aria-pressed]="showRegisterPassword()"
                      [disabled]="busy() || auth.isDevMode()"
                      (click)="toggleRegisterPasswordVisibility()"
                      class="absolute right-1.5 top-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)] disabled:opacity-50 cursor-pointer"
                    >
                      <lucide-icon
                        [img]="showRegisterPassword() ? eyeOffIcon : eyeIcon"
                        [size]="16"
                      />
                    </button>
                  </div>
                </div>

                <div>
                  <label
                    for="register-password-confirm"
                    class="mb-1.5 block text-[13px] font-medium text-[var(--text)]"
                  >
                    Passwort bestätigen
                  </label>
                  <input
                    z-input
                    id="register-password-confirm"
                    [type]="showRegisterPassword() ? 'text' : 'password'"
                    autocomplete="new-password"
                    placeholder="Passwort wiederholen"
                    data-testid="register-password-confirm"
                    [value]="registerPasswordConfirm()"
                    (input)="registerPasswordConfirm.set($any($event.target).value)"
                    [disabled]="busy() || auth.isDevMode()"
                  />
                </div>

                <button
                  z-button
                  type="submit"
                  class="w-full bg-[var(--accent)] text-[var(--accent-foreground)]"
                  data-testid="register-submit"
                  [disabled]="busy() || auth.isDevMode()"
                >
                  @if (busy()) {
                    <lucide-icon [img]="spinnerIcon" [size]="17" class="animate-spin" />
                    <span>Konto erstellen…</span>
                  } @else {
                    <span>Konto erstellen</span>
                  }
                </button>

                <p class="text-center text-[12px] text-[var(--text-muted)]">
                  Neue Konten werden von einem Admin freigeschaltet.
                </p>
              </form>
            }
          }
        </div>
      </z-card>
    </div>
  `,
})
export class LoginComponent implements OnInit {
  protected readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  protected readonly devUsersPageSize = DEV_USERS_PAGE_SIZE;

  protected readonly busy = signal(false);
  protected readonly activeTab = signal<LoginTab>(this.auth.isDevMode() ? 'dev' : 'login');
  protected readonly formError = signal<string | null>(null);
  protected readonly queryAuthError = signal<string | null>(null);

  protected readonly devSearch = signal('');
  protected readonly devUsersPage = signal(1);

  protected readonly loginIdentifier = signal('');
  protected readonly loginPassword = signal('');
  protected readonly showLoginPassword = signal(false);

  protected readonly registerFirstName = signal('');
  protected readonly registerLastName = signal('');
  protected readonly registerEmail = signal('');
  protected readonly registerPassword = signal('');
  protected readonly registerPasswordConfirm = signal('');
  protected readonly showRegisterPassword = signal(false);

  protected readonly spinnerIcon = LoaderCircle;
  protected readonly chevronIcon = ChevronRight;
  protected readonly searchIcon = Search;
  protected readonly clearIcon = X;
  protected readonly eyeIcon = Eye;
  protected readonly eyeOffIcon = EyeOff;
  protected readonly fingerprintIcon = Fingerprint;

  protected readonly tabs = computed<ZTabItem[]>(() => {
    if (this.auth.isDevMode()) {
      return [
        { value: 'dev', label: 'Dev-Konten' },
        { value: 'login', label: 'Anmelden' },
        { value: 'register', label: 'Registrieren' },
      ];
    }
    if (this.auth.registrationEnabled()) {
      return [
        { value: 'login', label: 'Anmelden' },
        { value: 'register', label: 'Registrieren' },
      ];
    }
    return [];
  });

  protected readonly effectiveTab = computed<LoginTab>(() => {
    const current = this.activeTab();
    if (this.auth.isDevMode()) {
      return current;
    }
    if (current === 'register' && this.auth.registrationEnabled()) {
      return 'register';
    }
    return 'login';
  });

  protected readonly subtitle = computed<string>(() => {
    switch (this.effectiveTab()) {
      case 'dev':
        return 'Wähle ein lokales Entwicklerkonto';
      case 'register':
        return 'Erstelle ein neues Konto';
      default:
        return 'Melde dich mit deinem Konto an';
    }
  });

  protected readonly displayedError = computed<string | null>(
    () => this.formError() ?? this.auth.authError() ?? this.queryAuthError(),
  );

  protected readonly showGoogleButton = computed<boolean>(
    () => this.auth.isDevMode() || this.auth.googleLoginEnabled(),
  );

  protected readonly showSocialSection = computed<boolean>(() => this.showGoogleButton());

  protected readonly showPasskeyLogin = computed<boolean>(
    () => !this.auth.isDevMode() && this.auth.passkeyLoginEnabled(),
  );

  /** Identifier remembered after a passkey was set up or used on this device. */
  protected readonly rememberedIdentifier = signal('');
  private readonly showFullForm = signal(false);

  /** One-tap passkey login: only when passkeys work here and we know whom to ask for. */
  protected readonly quickPasskey = computed<boolean>(
    () => this.showPasskeyLogin() && this.rememberedIdentifier() !== '' && !this.showFullForm(),
  );

  protected readonly showPasswordLogin = computed<boolean>(
    () => this.auth.isDevMode() || this.auth.passwordLoginEnabled(),
  );

  protected readonly showEmailForm = computed<boolean>(() => {
    if (this.effectiveTab() === 'register') {
      return true;
    }
    return this.showPasswordLogin();
  });

  protected readonly filteredDevUsers = computed(() => {
    const query = this.devSearch().trim().toLowerCase();
    const users = this.auth.devUsers();
    if (!query) {
      return users;
    }
    return users.filter(
      (u) =>
        u.displayName.toLowerCase().includes(query) ||
        u.username.toLowerCase().includes(query) ||
        u.roles.some((r) => r.toLowerCase().includes(query)),
    );
  });

  protected readonly paginatedDevUsers = computed(() => {
    const list = this.filteredDevUsers();
    const totalPages = Math.max(1, Math.ceil(list.length / DEV_USERS_PAGE_SIZE));
    const safePage = Math.min(Math.max(1, this.devUsersPage()), totalPages);
    const start = (safePage - 1) * DEV_USERS_PAGE_SIZE;
    return list.slice(start, start + DEV_USERS_PAGE_SIZE);
  });

  ngOnInit(): void {
    const code = this.route.snapshot.queryParamMap.get('authError');
    this.queryAuthError.set(mapAuthErrorCode(code));
    if (this.showPasskeyLogin()) {
      const remembered = this.auth.lastPasskeyIdentifier();
      this.rememberedIdentifier.set(remembered);
      if (!this.loginIdentifier()) {
        this.loginIdentifier.set(remembered);
      }
    }
  }

  protected useOtherAccount(): void {
    this.clearAllErrors();
    this.showFullForm.set(true);
  }

  protected onTabChange(value: string): void {
    if (value === 'dev' || value === 'login' || value === 'register') {
      this.activeTab.set(value);
      this.clearAllErrors();
    }
  }

  protected onDevSearchChange(value: string): void {
    this.devSearch.set(value);
    this.devUsersPage.set(1);
  }

  protected clearDevSearch(): void {
    this.devSearch.set('');
    this.devUsersPage.set(1);
  }

  protected toggleLoginPasswordVisibility(): void {
    this.showLoginPassword.update((v) => !v);
  }

  protected toggleRegisterPasswordVisibility(): void {
    this.showRegisterPassword.update((v) => !v);
  }

  protected async submitLogin(event: Event): Promise<void> {
    event.preventDefault();
    if (this.auth.isDevMode() || this.busy()) {
      return;
    }
    this.clearAllErrors();

    const identifier = this.loginIdentifier().trim();
    const password = this.loginPassword();

    if (!identifier) {
      this.formError.set('Bitte gib deine E-Mail-Adresse oder deinen Benutzernamen ein.');
      return;
    }
    if (password.length === 0) {
      this.formError.set('Bitte gib dein Passwort ein.');
      return;
    }

    this.busy.set(true);
    try {
      const ok = await this.auth.loginWithPassword(identifier, password);
      if (ok) {
        this.loginPassword.set('');
        await this.router.navigateByUrl(this.auth.defaultRouteForCurrentUser());
      }
    } finally {
      this.busy.set(false);
    }
  }

  protected async loginWithPasskey(): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.clearAllErrors();
    const identifier = (
      this.quickPasskey() ? this.rememberedIdentifier() : this.loginIdentifier()
    ).trim();
    if (!identifier) {
      this.formError.set('Bitte gib zuerst deine E-Mail-Adresse oder deinen Benutzernamen ein.');
      return;
    }
    this.busy.set(true);
    try {
      if (await this.auth.loginWithPasskey(identifier)) {
        await this.router.navigateByUrl(this.auth.defaultRouteForCurrentUser());
      }
    } finally {
      this.busy.set(false);
    }
  }

  protected async submitRegister(event: Event): Promise<void> {
    event.preventDefault();
    if (this.auth.isDevMode() || this.busy()) {
      return;
    }
    this.clearAllErrors();

    const firstName = this.registerFirstName().trim();
    const lastName = this.registerLastName().trim();
    const email = this.registerEmail().trim();
    const password = this.registerPassword();
    const confirmPassword = this.registerPasswordConfirm();

    if (!firstName || !lastName) {
      this.formError.set('Bitte gib deinen Vor- und Nachnamen ein.');
      return;
    }
    if (!BASIC_EMAIL_REGEX.test(email)) {
      this.formError.set('Bitte gib eine gültige E-Mail-Adresse ein.');
      return;
    }
    if (password.length < MIN_PASSWORD_LENGTH) {
      this.formError.set(`Das Passwort muss mindestens ${MIN_PASSWORD_LENGTH} Zeichen lang sein.`);
      return;
    }
    if (password !== confirmPassword) {
      this.formError.set('Die Passwörter stimmen nicht überein.');
      return;
    }

    this.busy.set(true);
    try {
      const ok = await this.auth.register({ firstName, lastName, email, password });
      if (ok) {
        this.registerPassword.set('');
        this.registerPasswordConfirm.set('');
        await this.router.navigateByUrl(this.auth.defaultRouteForCurrentUser());
      }
    } finally {
      this.busy.set(false);
    }
  }

  protected async loginWithIdp(provider: IdpProvider): Promise<void> {
    if (this.auth.isDevMode() || this.busy()) {
      return;
    }
    this.clearAllErrors();
    this.busy.set(true);
    try {
      await this.auth.startIdpLogin(provider);
    } finally {
      this.busy.set(false);
    }
  }

  protected async selectDevUser(userId: number): Promise<void> {
    this.clearAllErrors();
    this.busy.set(true);
    try {
      const ok = await this.auth.switchDevUser(userId);
      if (ok) {
        await this.router.navigateByUrl(this.auth.defaultRouteForCurrentUser());
      }
    } finally {
      this.busy.set(false);
    }
  }

  private clearAllErrors(): void {
    this.formError.set(null);
    this.queryAuthError.set(null);
    this.auth.clearAuthError();
  }
}
