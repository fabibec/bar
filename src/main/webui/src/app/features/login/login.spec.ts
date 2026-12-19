import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppConfigDto, DevUserDto, UserDto } from '../../core/api.models';
import { AuthService } from '../../core/auth.service';
import { LoginComponent, mapAuthErrorCode } from './login';

const ZITADEL_CONFIG: AppConfigDto = {
  authMode: 'zitadel',
  zitadelIssuer: 'https://auth.example.test',
  zitadelClientId: 'bar-web',
  zitadelScope: 'openid profile email',
  barName: 'Die Bar',
  passwordLoginEnabled: true,
  registrationEnabled: true,
  googleLoginEnabled: true,
  appleLoginEnabled: true,
};

const DEV_CONFIG: AppConfigDto = {
  authMode: 'dev',
  zitadelIssuer: '',
  zitadelClientId: '',
  zitadelScope: 'openid profile email',
  barName: 'Die Bar',
};

const DEV_USERS: DevUserDto[] = Array.from({ length: 8 }, (_, idx) => ({
  id: idx + 1,
  username: `dev-${idx + 1}`,
  displayName: `Dev User ${idx + 1}`,
  avatarColor: '#18181b',
  roles: idx === 0 ? ['admin', 'member'] : ['member'],
}));

const MEMBER_USER: UserDto = {
  id: 1,
  username: 'alice',
  displayName: 'Alice',
  email: 'alice@example.test',
  avatarColor: '#18181b',
  active: true,
  roles: ['member'],
  createdAt: '2026-01-01T00:00:00Z',
};

function makeActivatedRoute(queryParams: Record<string, string> = {}) {
  return {
    snapshot: {
      queryParamMap: convertToParamMap(queryParams),
    },
  };
}

describe('mapAuthErrorCode', () => {
  it('maps known auth error query codes to German messages and handles unknown/empty values', () => {
    expect(mapAuthErrorCode('idp_failed')).toBe(
      'Anmeldung über den Anbieter fehlgeschlagen. Bitte erneut versuchen.',
    );
    expect(mapAuthErrorCode('account_exists')).toBe(
      'Ein Konto mit dieser E-Mail existiert bereits. Bitte melde dich mit E-Mail und Passwort an.',
    );
    expect(mapAuthErrorCode('invalid_state')).toBe(
      'Die Anmeldesitzung ist abgelaufen. Bitte starte die Anmeldung erneut.',
    );
    expect(mapAuthErrorCode('cancelled')).toBe('Anmeldung abgebrochen.');
    expect(mapAuthErrorCode('unexpected_error')).toBe(
      'Anmeldung fehlgeschlagen. Bitte erneut versuchen.',
    );
    expect(mapAuthErrorCode(null)).toBeNull();
    expect(mapAuthErrorCode('')).toBeNull();
  });
});

describe('LoginComponent', () => {
  let fixture: ComponentFixture<LoginComponent>;
  let auth: AuthService;
  let router: Router;

  async function setup(options: {
    config: AppConfigDto;
    devUsers?: DevUserDto[];
    queryParams?: Record<string, string>;
  }): Promise<void> {
    await TestBed.configureTestingModule({
      imports: [LoginComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: ActivatedRoute, useValue: makeActivatedRoute(options.queryParams) },
      ],
    }).compileComponents();

    auth = TestBed.inject(AuthService);
    router = TestBed.inject(Router);
    auth.setStateForTesting({
      config: options.config,
      user: null,
      devUsers: options.devUsers ?? [],
      authError: null,
    });

    fixture = TestBed.createComponent(LoginComponent);
    fixture.detectChanges();
  }

  function el(): HTMLElement {
    return fixture.nativeElement as HTMLElement;
  }

  function setInput(testId: string, value: string): HTMLInputElement {
    const input = el().querySelector<HTMLInputElement>(`[data-testid="${testId}"]`);
    expect(input).not.toBeNull();
    if (!input) {
      throw new Error(`Missing input ${testId}`);
    }
    input.value = value;
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    return input;
  }

  function clickTab(label: string): void {
    const tabs = Array.from(el().querySelectorAll<HTMLButtonElement>('button[role="tab"]'));
    const tab = tabs.find((btn) => btn.textContent?.trim() === label);
    expect(tab).toBeDefined();
    tab?.click();
    fixture.detectChanges();
  }

  describe('zitadel mode', () => {
    beforeEach(async () => {
      await setup({ config: ZITADEL_CONFIG });
    });

    it('renders login and register tabs, Apple/Google social buttons, and password form', () => {
      const tabs = Array.from(el().querySelectorAll<HTMLButtonElement>('button[role="tab"]')).map(
        (b) => b.textContent?.trim(),
      );
      expect(tabs).toEqual(['Anmelden', 'Registrieren']);
      expect(el().querySelector('[data-testid="login-apple-btn"]')).not.toBeNull();
      expect(el().querySelector('[data-testid="login-google-btn"]')).not.toBeNull();
      expect(el().querySelector('[data-testid="login-identifier"]')).not.toBeNull();
      expect(el().querySelector('[data-testid="login-password"]')).not.toBeNull();
      expect(el().textContent).toContain('Oder mit E-Mail');
    });

    it('triggers startIdpLogin for Apple and Google buttons', async () => {
      const idpSpy = vi.spyOn(auth, 'startIdpLogin').mockResolvedValue(true);

      el().querySelector<HTMLButtonElement>('[data-testid="login-apple-btn"]')?.click();
      await fixture.whenStable();
      expect(idpSpy).toHaveBeenCalledWith('apple');

      el().querySelector<HTMLButtonElement>('[data-testid="login-google-btn"]')?.click();
      await fixture.whenStable();
      expect(idpSpy).toHaveBeenCalledWith('google');
    });

    it('toggles password visibility on login form', () => {
      const input = el().querySelector<HTMLInputElement>('[data-testid="login-password"]');
      const toggle = el().querySelector<HTMLButtonElement>('[data-testid="login-password-toggle"]');
      expect(input?.type).toBe('password');

      toggle?.click();
      fixture.detectChanges();
      expect(input?.type).toBe('text');

      toggle?.click();
      fixture.detectChanges();
      expect(input?.type).toBe('password');
    });

    it('validates empty login fields and submits valid credentials', async () => {
      const loginSpy = vi.spyOn(auth, 'loginWithPassword').mockImplementation(async () => {
        auth.setStateForTesting({ user: MEMBER_USER });
        return true;
      });
      const navSpy = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);

      el().querySelector<HTMLButtonElement>('[data-testid="login-submit"]')?.click();
      fixture.detectChanges();
      expect(loginSpy).not.toHaveBeenCalled();
      expect(el().querySelector('[data-testid="auth-error-alert"]')?.textContent).toContain(
        'E-Mail',
      );

      setInput('login-identifier', 'alice@example.test');
      setInput('login-password', 'super-secret');
      el().querySelector<HTMLButtonElement>('[data-testid="login-submit"]')?.click();
      await fixture.whenStable();
      fixture.detectChanges();

      expect(loginSpy).toHaveBeenCalledWith('alice@example.test', 'super-secret');
      expect(navSpy).toHaveBeenCalledWith('/dashboard');
    });

    it('validates registration fields (short password, mismatched confirm) and submits valid registration', async () => {
      clickTab('Registrieren');
      expect(el().textContent).toContain('Neue Konten werden von einem Admin freigeschaltet.');

      const registerSpy = vi.spyOn(auth, 'register').mockImplementation(async () => {
        auth.setStateForTesting({
          user: { ...MEMBER_USER, roles: ['pending'] },
        });
        return true;
      });
      const navSpy = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);

      setInput('register-first-name', 'Max');
      setInput('register-last-name', 'Mustermann');
      setInput('register-email', 'max@example.test');
      setInput('register-password', 'short');
      setInput('register-password-confirm', 'short');
      el().querySelector<HTMLButtonElement>('[data-testid="register-submit"]')?.click();
      fixture.detectChanges();
      expect(registerSpy).not.toHaveBeenCalled();
      expect(el().querySelector('[data-testid="auth-error-alert"]')?.textContent).toContain(
        'mindestens 8 Zeichen',
      );

      setInput('register-password', 'LongEnough123!');
      setInput('register-password-confirm', 'Different123!');
      el().querySelector<HTMLButtonElement>('[data-testid="register-submit"]')?.click();
      fixture.detectChanges();
      expect(registerSpy).not.toHaveBeenCalled();
      expect(el().querySelector('[data-testid="auth-error-alert"]')?.textContent).toContain(
        'stimmen nicht überein',
      );

      setInput('register-password-confirm', 'LongEnough123!');
      el().querySelector<HTMLButtonElement>('[data-testid="register-submit"]')?.click();
      await fixture.whenStable();
      fixture.detectChanges();

      expect(registerSpy).toHaveBeenCalledWith({
        firstName: 'Max',
        lastName: 'Mustermann',
        email: 'max@example.test',
        password: 'LongEnough123!',
      });
      expect(navSpy).toHaveBeenCalledWith('/pending');
    });
  });

  describe('query authError mapping', () => {
    it('displays German alert mapped from ?authError query param', async () => {
      await setup({ config: ZITADEL_CONFIG, queryParams: { authError: 'account_exists' } });
      const alert = el().querySelector('[data-testid="auth-error-alert"]');
      expect(alert?.textContent).toContain(
        'Ein Konto mit dieser E-Mail existiert bereits. Bitte melde dich mit E-Mail und Passwort an.',
      );
    });
  });

  describe('dev mode', () => {
    beforeEach(async () => {
      await setup({ config: DEV_CONFIG, devUsers: DEV_USERS });
    });

    it('defaults to Dev-Konten tab with search and 6/page pagination', () => {
      const tabs = Array.from(el().querySelectorAll<HTMLButtonElement>('button[role="tab"]')).map(
        (b) => b.textContent?.trim(),
      );
      expect(tabs).toEqual(['Dev-Konten', 'Anmelden', 'Registrieren']);
      expect(el().querySelector('[data-testid="dev-user-search"]')).not.toBeNull();
      expect(el().querySelector('[data-testid="dev-users-pagination"]')).not.toBeNull();
      expect(el().textContent).toContain('Dev User 1');
      expect(el().textContent).not.toContain('Dev User 7');
    });

    it('renders disabled ZardUI auth preview in Anmelden and Registrieren tabs during dev mode', () => {
      clickTab('Anmelden');
      expect(el().querySelector('[data-testid="dev-preview-notice"]')?.textContent).toContain(
        'APP_AUTH_MODE=zitadel',
      );
      expect(
        el().querySelector<HTMLButtonElement>('[data-testid="login-apple-btn"]')?.disabled,
      ).toBe(true);
      expect(
        el().querySelector<HTMLButtonElement>('[data-testid="login-google-btn"]')?.disabled,
      ).toBe(true);
      expect(el().querySelector<HTMLButtonElement>('[data-testid="login-submit"]')?.disabled).toBe(
        true,
      );

      clickTab('Registrieren');
      expect(el().querySelector('[data-testid="dev-preview-notice"]')).not.toBeNull();
      expect(
        el().querySelector<HTMLButtonElement>('[data-testid="register-submit"]')?.disabled,
      ).toBe(true);
    });
  });
});
