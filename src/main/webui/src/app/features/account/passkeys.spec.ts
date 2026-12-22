import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UserDto } from '../../core/api.models';
import { AuthService, PASSKEY_IDENTIFIER_KEY } from '../../core/auth.service';
import { ToastService } from '../../core/toast.service';
import { WEBAUTHN, type WebAuthnApi } from '../../core/webauthn';
import { fakeRegistration, installMemoryLocalStorage } from '../../core/webauthn.testing';
import { PasskeyManagerComponent } from './passkeys';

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

const REGISTER_START = {
  passkeyId: 'pk-1',
  publicKey: {
    challenge: 'cmVnLWNoYWw',
    rp: { id: 'bar.example.test', name: 'ZITADEL' },
    user: { id: 'dXNlcg', name: 'paula', displayName: 'Paula' },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
  },
};

describe('PasskeyManagerComponent', () => {
  let storage: Storage;
  beforeEach(() => {
    storage = installMemoryLocalStorage();
  });
  let fixture: ComponentFixture<PasskeyManagerComponent>;
  let httpMock: HttpTestingController;
  let toast: ToastService;
  let webAuthn: {
    supported: () => boolean;
    create: ReturnType<typeof vi.fn>;
    get: ReturnType<typeof vi.fn>;
  };

  async function setup(initial: object[] = []) {
    webAuthn = {
      supported: () => true,
      create: vi.fn(async () => fakeRegistration()),
      get: vi.fn(),
    };
    await TestBed.configureTestingModule({
      imports: [PasskeyManagerComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: WEBAUTHN, useValue: webAuthn as unknown as WebAuthnApi },
      ],
    }).compileComponents();
    httpMock = TestBed.inject(HttpTestingController);
    toast = TestBed.inject(ToastService);
    TestBed.inject(AuthService).setStateForTesting({ user: USER });
    fixture = TestBed.createComponent(PasskeyManagerComponent);
    fixture.detectChanges();
    httpMock.expectOne('/api/auth/passkeys').flush(initial);
    await settle();
  }

  const el = () => fixture.nativeElement as HTMLElement;

  /** Waits until the async reload after an HTTP flush has rendered. */
  async function settle(): Promise<void> {
    await vi.waitFor(() => {
      fixture.detectChanges();
      expect(el().textContent).not.toContain('Lade Passkeys');
    });
  }

  afterEach(() => {
    httpMock.verify();
    storage.clear();
  });

  it('shows an empty state and lists existing passkeys', async () => {
    await setup([]);
    expect(el().querySelector('[data-testid="passkey-empty"]')).not.toBeNull();
    TestBed.resetTestingModule();
    await setup([{ id: 'pk-9', name: 'iPhone' }]);
    expect(el().querySelector('[data-testid="passkey-list"]')?.textContent).toContain('iPhone');
  });

  it('registers a passkey with the typed name and reloads the list', async () => {
    await setup([]);
    const success = vi.spyOn(toast, 'success');
    const input = el().querySelector<HTMLInputElement>('[data-testid="passkey-name"]');
    if (!input) throw new Error('name input missing');
    input.value = ' iPhone ';
    input.dispatchEvent(new Event('input'));
    el().querySelector<HTMLButtonElement>('[data-testid="passkey-add"]')?.click();

    httpMock.expectOne('/api/auth/passkeys/register/start').flush(REGISTER_START);
    await vi.waitFor(() => expect(webAuthn.create).toHaveBeenCalledOnce());
    const finish = await vi.waitFor(() => httpMock.expectOne('/api/auth/passkeys/register/finish'));
    expect(finish.request.body).toEqual({
      passkeyId: 'pk-1',
      name: 'iPhone',
      credential: {
        type: 'public-key',
        id: 'Y3JlZC0x',
        rawId: 'Y3JlZC0x',
        response: { attestationObject: 'YXR0', clientDataJSON: 'Y2Rq' },
      },
    });
    finish.flush(null, { status: 204, statusText: 'No Content' });
    const reload = await vi.waitFor(() => httpMock.expectOne('/api/auth/passkeys'));
    reload.flush([{ id: 'pk-1', name: 'iPhone' }]);
    await settle();

    expect(success).toHaveBeenCalledWith('Passkey eingerichtet.');
    expect(storage.getItem(PASSKEY_IDENTIFIER_KEY)).toBe('paula@example.test');
    expect(el().textContent).toContain('iPhone');
  });

  it('shows a friendly error when the user cancels the browser prompt', async () => {
    await setup([]);
    webAuthn.create.mockRejectedValue(new DOMException('no', 'NotAllowedError'));
    const error = vi.spyOn(toast, 'error');
    el().querySelector<HTMLButtonElement>('[data-testid="passkey-add"]')?.click();
    httpMock.expectOne('/api/auth/passkeys/register/start').flush(REGISTER_START);

    await vi.waitFor(() =>
      expect(error).toHaveBeenCalledWith('Vorgang abgebrochen oder Zeit abgelaufen.'),
    );
    httpMock.expectNone('/api/auth/passkeys/register/finish');
  });

  it('removes a passkey', async () => {
    await setup([{ id: 'pk-9', name: 'iPhone' }]);
    el().querySelector<HTMLButtonElement>('[data-testid="passkey-remove-pk-9"]')?.click();
    const del = httpMock.expectOne('/api/auth/passkeys/pk-9');
    expect(del.request.method).toBe('DELETE');
    del.flush(null, { status: 204, statusText: 'No Content' });
    const reload = await vi.waitFor(() => httpMock.expectOne('/api/auth/passkeys'));
    reload.flush([]);
    await settle();
    expect(el().querySelector('[data-testid="passkey-empty"]')).not.toBeNull();
  });

  it('rejects a malformed list response', async () => {
    const errorSpy = vi.spyOn(ToastService.prototype, 'error');
    await setup([{ id: 1 }]);
    expect(errorSpy).toHaveBeenCalledWith('Ungültige Antwort vom Server erhalten.');
    errorSpy.mockRestore();
  });
});
