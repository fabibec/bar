import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type AppConfigDto, isAppConfigDto, type UserDto } from './api.models';
import {
  AuthService,
  DEV_USER_HEADER,
  DEV_USER_SESSION_KEY,
  EXTERNAL_NAVIGATOR,
  parseSafeRedirectUrl,
} from './auth.service';

const DEV_CONFIG: AppConfigDto = {
  authMode: 'dev',
  zitadelIssuer: '',
  zitadelClientId: '',
  zitadelScope: 'openid profile email',
  barName: 'Test Bar',
};

const ZITADEL_CONFIG: AppConfigDto = {
  authMode: 'zitadel',
  zitadelIssuer: 'https://auth.example.test',
  zitadelClientId: 'bar-web',
  zitadelScope: 'openid profile email',
  barName: 'Die Bar',
  passwordLoginEnabled: true,
  registrationEnabled: true,
  googleLoginEnabled: true,
};

function makeUser(roles: UserDto['roles'], id = 1): UserDto {
  return {
    id,
    username: `user-${id}`,
    displayName: `User ${id}`,
    email: `user${id}@example.test`,
    avatarColor: '#007aff',
    active: true,
    roles,
    createdAt: '2026-01-01T00:00:00Z',
  };
}

describe('isAppConfigDto', () => {
  it('accepts configs with and without optional auth capability flags', () => {
    expect(isAppConfigDto(DEV_CONFIG)).toBe(true);
    expect(isAppConfigDto(ZITADEL_CONFIG)).toBe(true);
  });

  it('rejects non-boolean optional auth capability flags', () => {
    expect(isAppConfigDto({ ...ZITADEL_CONFIG, passwordLoginEnabled: 'yes' })).toBe(false);
    expect(isAppConfigDto({ ...ZITADEL_CONFIG, registrationEnabled: 1 })).toBe(false);
    expect(isAppConfigDto({ ...ZITADEL_CONFIG, googleLoginEnabled: null })).toBe(false);
  });
});

describe('parseSafeRedirectUrl', () => {
  it('accepts https URLs', () => {
    const parsed = parseSafeRedirectUrl('https://accounts.google.com/o/oauth2/v2/auth?state=1');
    expect(parsed?.toString()).toBe('https://accounts.google.com/o/oauth2/v2/auth?state=1');
  });

  it('allows http localhost only when current origin is localhost', () => {
    expect(
      parseSafeRedirectUrl('http://localhost:8085/oauth/authorize', 'http://localhost:8080')?.href,
    ).toBe('http://localhost:8085/oauth/authorize');
    expect(
      parseSafeRedirectUrl('http://127.0.0.1:8085/oauth/authorize', 'http://127.0.0.1:8080')?.href,
    ).toBe('http://127.0.0.1:8085/oauth/authorize');
    expect(
      parseSafeRedirectUrl('http://localhost:8085/oauth/authorize', 'https://bar.example.com'),
    ).toBeNull();
    expect(
      parseSafeRedirectUrl('http://evil.example/oauth/authorize', 'http://localhost:8080'),
    ).toBeNull();
  });

  it('rejects unsafe schemes, credentials, and malformed URLs', () => {
    expect(parseSafeRedirectUrl('javascript:alert(1)')).toBeNull();
    expect(parseSafeRedirectUrl('data:text/html,<script>alert(1)</script>')).toBeNull();
    expect(parseSafeRedirectUrl('https://user:pass@auth.example.test/login')).toBeNull();
    expect(parseSafeRedirectUrl('')).toBeNull();
    expect(parseSafeRedirectUrl('not-a-url')).toBeNull();
  });
});

describe('AuthService', () => {
  let service: AuthService;
  let httpMock: HttpTestingController;
  let navigateExternal: ReturnType<typeof vi.fn<(url: string) => void>>;

  beforeEach(() => {
    sessionStorage.clear();
    navigateExternal = vi.fn<(url: string) => void>();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: EXTERNAL_NAVIGATOR, useValue: navigateExternal },
      ],
    });
    service = TestBed.inject(AuthService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
    sessionStorage.clear();
  });

  it('identifies pending-only users correctly', () => {
    service.setStateForTesting({ config: DEV_CONFIG, user: makeUser(['pending']) });
    expect(service.isPendingOnly()).toBe(true);
    expect(service.isKioskOnly()).toBe(false);
    expect(service.defaultRouteForCurrentUser()).toBe('/pending');

    service.setStateForTesting({ user: makeUser(['pending', 'member']) });
    expect(service.isPendingOnly()).toBe(false);
    expect(service.defaultRouteForCurrentUser()).toBe('/dashboard');
  });

  it('identifies kiosk-only users correctly', () => {
    service.setStateForTesting({ config: DEV_CONFIG, user: makeUser(['kiosk']) });
    expect(service.isKioskOnly()).toBe(true);
    expect(service.isPendingOnly()).toBe(false);
    expect(service.defaultRouteForCurrentUser()).toBe('/kiosk');

    service.setStateForTesting({ user: makeUser(['kiosk', 'member']) });
    expect(service.isKioskOnly()).toBe(false);
    expect(service.defaultRouteForCurrentUser()).toBe('/dashboard');
  });

  it('checks single and multiple roles', () => {
    service.setStateForTesting({ config: DEV_CONFIG, user: makeUser(['member', 'treasurer']) });
    expect(service.hasRole('member')).toBe(true);
    expect(service.hasRole('admin')).toBe(false);
    expect(service.hasAnyRole('admin', 'treasurer')).toBe(true);
    expect(service.hasAnyRole('admin', 'kiosk')).toBe(false);
  });

  it('exposes auth capability flags from AppConfigDto with false defaults', () => {
    service.setStateForTesting({ config: DEV_CONFIG });
    expect(service.passwordLoginEnabled()).toBe(false);
    expect(service.registrationEnabled()).toBe(false);
    expect(service.googleLoginEnabled()).toBe(false);

    service.setStateForTesting({ config: ZITADEL_CONFIG });
    expect(service.passwordLoginEnabled()).toBe(true);
    expect(service.registrationEnabled()).toBe(true);
    expect(service.googleLoginEnabled()).toBe(true);
  });

  it('treats 401 on /api/me during zitadel initialize as normal logged-out state without setting authError', async () => {
    const promise = service.initialize();

    const configReq = httpMock.expectOne('/api/config');
    expect(configReq.request.withCredentials).toBe(true);
    configReq.flush(ZITADEL_CONFIG);

    await Promise.resolve();
    const meReq = httpMock.expectOne('/api/me');
    expect(meReq.request.withCredentials).toBe(true);
    meReq.flush(
      { error: { code: 'unauthorized', message: 'Not logged in' } },
      { status: 401, statusText: 'Unauthorized' },
    );

    await promise;
    expect(service.initialized()).toBe(true);
    expect(service.isAuthenticated()).toBe(false);
    expect(service.currentUser()).toBeNull();
    expect(service.authError()).toBeNull();
  });

  it('loads existing cookie session on zitadel initialize when /api/me succeeds', async () => {
    const promise = service.initialize();

    httpMock.expectOne('/api/config').flush(ZITADEL_CONFIG);
    await Promise.resolve();

    const meReq = httpMock.expectOne('/api/me');
    expect(meReq.request.withCredentials).toBe(true);
    meReq.flush(makeUser(['member'], 9));

    await promise;
    expect(service.isAuthenticated()).toBe(true);
    expect(service.currentUser()?.id).toBe(9);
    expect(service.authError()).toBeNull();
  });

  it('logs in with password via /api/auth/login with credentials', async () => {
    service.setStateForTesting({ config: ZITADEL_CONFIG, user: null });

    const promise = service.loginWithPassword(' alice@example.test ', 'secret-pass-123');
    const req = httpMock.expectOne('/api/auth/login');
    expect(req.request.method).toBe('POST');
    expect(req.request.withCredentials).toBe(true);
    expect(req.request.body).toEqual({
      identifier: 'alice@example.test',
      password: 'secret-pass-123',
    });
    req.flush(makeUser(['member'], 12));

    expect(await promise).toBe(true);
    expect(service.currentUser()?.id).toBe(12);
    expect(service.authError()).toBeNull();
  });

  it('surfaces backend error message on failed password login', async () => {
    service.setStateForTesting({ config: ZITADEL_CONFIG, user: null });

    const promise = service.loginWithPassword('alice@example.test', 'wrong');
    const req = httpMock.expectOne('/api/auth/login');
    req.flush(
      { error: { code: 'invalid_credentials', message: 'Zugangsdaten ungültig.' } },
      { status: 401, statusText: 'Unauthorized' },
    );

    expect(await promise).toBe(false);
    expect(service.currentUser()).toBeNull();
    expect(service.authError()).toBe('Zugangsdaten ungültig.');

    service.clearAuthError();
    expect(service.authError()).toBeNull();
  });

  it('registers account via /api/auth/register with credentials and handles 409 conflicts', async () => {
    service.setStateForTesting({ config: ZITADEL_CONFIG, user: null });

    const okPromise = service.register({
      firstName: 'Max',
      lastName: 'Mustermann',
      email: 'max@example.test',
      password: 'Password123!',
    });
    const okReq = httpMock.expectOne('/api/auth/register');
    expect(okReq.request.method).toBe('POST');
    expect(okReq.request.withCredentials).toBe(true);
    expect(okReq.request.body).toEqual({
      givenName: 'Max',
      familyName: 'Mustermann',
      email: 'max@example.test',
      password: 'Password123!',
    });
    okReq.flush(makeUser(['pending'], 21));

    expect(await okPromise).toBe(true);
    expect(service.currentUser()?.id).toBe(21);
    expect(service.isPendingOnly()).toBe(true);

    const conflictPromise = service.register({
      firstName: 'Max',
      lastName: 'Mustermann',
      email: 'max@example.test',
      password: 'Password123!',
    });
    const conflictReq = httpMock.expectOne('/api/auth/register');
    conflictReq.flush(
      { error: { code: 'email_exists', message: 'Diese E-Mail-Adresse ist bereits registriert.' } },
      { status: 409, statusText: 'Conflict' },
    );

    expect(await conflictPromise).toBe(false);
    expect(service.authError()).toBe('Diese E-Mail-Adresse ist bereits registriert.');
  });

  it('starts IDP login and redirects only to safe authUrl', async () => {
    service.setStateForTesting({ config: ZITADEL_CONFIG, user: null });

    const promise = service.startIdpLogin('google');
    const req = httpMock.expectOne('/api/auth/idp/start');
    expect(req.request.method).toBe('POST');
    expect(req.request.withCredentials).toBe(true);
    expect(req.request.body).toEqual({ provider: 'google' });
    req.flush({ authUrl: 'https://accounts.google.com/o/oauth2/v2/auth?state=abc' });

    expect(await promise).toBe(true);
    expect(navigateExternal).toHaveBeenCalledWith(
      'https://accounts.google.com/o/oauth2/v2/auth?state=abc',
    );
    expect(service.authError()).toBeNull();
  });

  it('rejects the removed apple provider without calling the backend', async () => {
    service.setStateForTesting({ config: ZITADEL_CONFIG, user: null });

    expect(await service.startIdpLogin('apple' as never)).toBe(false);
    httpMock.expectNone('/api/auth/idp/start');
    expect(service.authError()).toBe('Unbekannter Anmeldeanbieter.');
    expect(isAppConfigDto({ ...ZITADEL_CONFIG, appleLoginEnabled: true })).toBe(true);
  });

  it('rejects unsafe IDP redirect URLs without navigating', async () => {
    service.setStateForTesting({ config: ZITADEL_CONFIG, user: null });

    const promise = service.startIdpLogin('google');
    const req = httpMock.expectOne('/api/auth/idp/start');
    req.flush({ authUrl: 'javascript:alert(document.cookie)' });

    expect(await promise).toBe(false);
    expect(navigateExternal).not.toHaveBeenCalled();
    expect(service.authError()).toBeTruthy();
  });

  it('logs out via POST /api/auth/logout in zitadel mode and ignores network errors cleanly', async () => {
    service.setStateForTesting({ config: ZITADEL_CONFIG, user: makeUser(['member'], 5) });

    const promise = service.logout();
    const req = httpMock.expectOne('/api/auth/logout');
    expect(req.request.method).toBe('POST');
    expect(req.request.withCredentials).toBe(true);
    req.error(new ProgressEvent('network_error'));

    await promise;
    expect(service.currentUser()).toBeNull();
    expect(service.isAuthenticated()).toBe(false);
  });

  it('switches dev user, persists id in sessionStorage, and sends X-Dev-User-Id header', async () => {
    service.setStateForTesting({ config: DEV_CONFIG, user: null, devUserId: null });

    const promise = service.switchDevUser(42);
    const req = httpMock.expectOne('/api/me');
    expect(req.request.headers.get(DEV_USER_HEADER)).toBe('42');
    req.flush(makeUser(['member', 'admin'], 42));

    const ok = await promise;
    expect(ok).toBe(true);
    expect(sessionStorage.getItem(DEV_USER_SESSION_KEY)).toBe('42');
    expect(service.devUserId()).toBe(42);
    expect(service.currentUser()?.id).toBe(42);
    expect(service.hasRole('admin')).toBe(true);
  });

  it('rejects invalid dev user ids without calling backend', async () => {
    service.setStateForTesting({ config: DEV_CONFIG, user: null, devUserId: null });
    expect(await service.switchDevUser(0)).toBe(false);
    expect(await service.switchDevUser(-5)).toBe(false);
    expect(await service.switchDevUser(1.5)).toBe(false);
  });
});
