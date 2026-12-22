import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppConfigDto, UserDto } from './api.models';
import { AuthService, PASSKEY_IDENTIFIER_KEY } from './auth.service';
import { WEBAUTHN, type WebAuthnApi } from './webauthn';
import { fakeAssertion, installMemoryLocalStorage } from './webauthn.testing';

const CONFIG: AppConfigDto = {
  authMode: 'zitadel',
  zitadelIssuer: 'https://auth.example.test',
  zitadelClientId: '',
  zitadelScope: '',
  barName: 'Die Bar',
  passwordLoginEnabled: true,
  passkeyLoginEnabled: true,
};

const USER: UserDto = {
  id: 3,
  username: 'paula',
  displayName: 'Paula',
  email: 'paula@example.test',
  avatarColor: '#18181b',
  active: true,
  roles: ['member'],
  createdAt: '2026-01-01T00:00:00Z',
};

const START_RESPONSE = {
  publicKey: {
    challenge: 'bG9naW4tY2hhbA',
    rpId: 'bar.example.test',
    allowCredentials: [{ type: 'public-key', id: 'Y3JlZC0x' }],
  },
};

describe('AuthService passkey login', () => {
  let storage: Storage;
  let service: AuthService;
  let httpMock: HttpTestingController;
  let webAuthn: {
    supported: ReturnType<typeof vi.fn>;
    create: ReturnType<typeof vi.fn>;
    get: ReturnType<typeof vi.fn>;
  };

  beforeEach(() => {
    storage = installMemoryLocalStorage();
    webAuthn = {
      supported: vi.fn(() => true),
      create: vi.fn(),
      get: vi.fn(async () => fakeAssertion()),
    };
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: WEBAUTHN, useValue: webAuthn as unknown as WebAuthnApi },
      ],
    });
    service = TestBed.inject(AuthService);
    httpMock = TestBed.inject(HttpTestingController);
    service.setStateForTesting({ config: CONFIG, user: null });
  });

  afterEach(() => {
    httpMock.verify();
    storage.clear();
  });

  it('is enabled only when the server flag is set and the browser supports WebAuthn', () => {
    expect(service.passkeyLoginEnabled()).toBe(true);
    service.setStateForTesting({ config: { ...CONFIG, passkeyLoginEnabled: false } });
    expect(service.passkeyLoginEnabled()).toBe(false);
  });

  it('is disabled when the browser lacks WebAuthn', () => {
    webAuthn.supported.mockReturnValue(false);
    service.setStateForTesting({ config: { ...CONFIG } });
    expect(service.passkeyLoginEnabled()).toBe(false);
  });

  it('runs start, browser assertion and finish, then stores the identifier', async () => {
    const promise = service.loginWithPasskey('  paula@example.test ');

    const start = httpMock.expectOne('/api/auth/passkey/login/start');
    expect(start.request.method).toBe('POST');
    expect(start.request.withCredentials).toBe(true);
    expect(start.request.body).toEqual({ identifier: 'paula@example.test' });
    start.flush(START_RESPONSE);

    await vi.waitFor(() => expect(webAuthn.get).toHaveBeenCalledOnce());
    const options = webAuthn.get.mock.calls[0][0] as PublicKeyCredentialRequestOptions;
    expect(options.challenge).toBeInstanceOf(ArrayBuffer);
    expect(options.rpId).toBe('bar.example.test');

    const finish = await vi.waitFor(() => httpMock.expectOne('/api/auth/passkey/login/finish'));
    expect(finish.request.withCredentials).toBe(true);
    expect(finish.request.body.credential.response.signature).toBe('c2lnLW9r');
    finish.flush(USER);

    expect(await promise).toBe(true);
    expect(service.currentUser()).toEqual(USER);
    expect(service.authError()).toBeNull();
    expect(storage.getItem(PASSKEY_IDENTIFIER_KEY)).toBe('paula@example.test');
    expect(service.lastPasskeyIdentifier()).toBe('paula@example.test');
  });

  it('requires an identifier and does not call the backend without one', async () => {
    expect(await service.loginWithPasskey('   ')).toBe(false);
    httpMock.expectNone('/api/auth/passkey/login/start');
    expect(service.authError()).toContain('E-Mail-Adresse');
  });

  it('shows the generic backend error when the start is rejected', async () => {
    const promise = service.loginWithPasskey('nobody');
    httpMock
      .expectOne('/api/auth/passkey/login/start')
      .flush(
        { error: { code: 'passkey_failed', message: 'Anmeldung mit Passkey nicht möglich' } },
        { status: 401, statusText: 'Unauthorized' },
      );
    expect(await promise).toBe(false);
    expect(webAuthn.get).not.toHaveBeenCalled();
    expect(service.authError()).toBe('Anmeldung mit Passkey nicht möglich.');
  });

  it('tells the user to wait when rate limited', async () => {
    const promise = service.loginWithPasskey('paula');
    httpMock
      .expectOne('/api/auth/passkey/login/start')
      .flush({ error: { code: 'rate_limited' } }, { status: 429, statusText: 'Too Many' });
    expect(await promise).toBe(false);
    expect(service.authError()).toContain('Zu viele Anmeldeversuche');
  });

  it('stops without calling finish when the user cancels the prompt', async () => {
    webAuthn.get.mockRejectedValue(new DOMException('cancelled', 'NotAllowedError'));
    const promise = service.loginWithPasskey('paula');
    httpMock.expectOne('/api/auth/passkey/login/start').flush(START_RESPONSE);

    expect(await promise).toBe(false);
    httpMock.expectNone('/api/auth/passkey/login/finish');
    expect(service.authError()).toBe('Vorgang abgebrochen oder Zeit abgelaufen.');
    expect(service.currentUser()).toBeNull();
  });

  it('rejects malformed start payloads without prompting', async () => {
    const promise = service.loginWithPasskey('paula');
    httpMock.expectOne('/api/auth/passkey/login/start').flush({ publicKey: { challenge: 'Yw==' } });
    expect(await promise).toBe(false);
    expect(webAuthn.get).not.toHaveBeenCalled();
    expect(service.authError()).toBe('Ungültige Antwort vom Anmeldedienst erhalten.');
  });

  it('rejects an invalid user payload from finish', async () => {
    const promise = service.loginWithPasskey('paula');
    httpMock.expectOne('/api/auth/passkey/login/start').flush(START_RESPONSE);
    const finish = await vi.waitFor(() => httpMock.expectOne('/api/auth/passkey/login/finish'));
    finish.flush({ id: 'not-a-user' });
    expect(await promise).toBe(false);
    expect(service.currentUser()).toBeNull();
    expect(storage.getItem(PASSKEY_IDENTIFIER_KEY)).toBeNull();
  });
});
