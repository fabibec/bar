import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter, Router } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppConfigDto, UserDto } from '../../core/api.models';
import { AuthService, PASSKEY_IDENTIFIER_KEY } from '../../core/auth.service';
import { WEBAUTHN, type WebAuthnApi } from '../../core/webauthn';
import { installMemoryLocalStorage } from '../../core/webauthn.testing';
import { LoginComponent } from './login';

const CONFIG: AppConfigDto = {
  authMode: 'zitadel',
  zitadelIssuer: 'https://auth.example.test',
  zitadelClientId: '',
  zitadelScope: '',
  barName: 'Die Bar',
  passwordLoginEnabled: true,
  registrationEnabled: true,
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

describe('LoginComponent passkey button', () => {
  let storage: Storage;
  beforeEach(() => {
    storage = installMemoryLocalStorage();
  });
  let fixture: ComponentFixture<LoginComponent>;
  let auth: AuthService;
  let router: Router;

  async function setup(options: { config?: AppConfigDto; supported?: boolean } = {}) {
    const webAuthn: WebAuthnApi = {
      supported: () => options.supported ?? true,
      create: vi.fn(),
      get: vi.fn(),
    };
    await TestBed.configureTestingModule({
      imports: [LoginComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        {
          provide: ActivatedRoute,
          useValue: { snapshot: { queryParamMap: convertToParamMap({}) } },
        },
        { provide: WEBAUTHN, useValue: webAuthn },
      ],
    }).compileComponents();
    auth = TestBed.inject(AuthService);
    router = TestBed.inject(Router);
    auth.setStateForTesting({ config: options.config ?? CONFIG, user: null });
    fixture = TestBed.createComponent(LoginComponent);
    fixture.detectChanges();
    await fixture.whenStable();
  }

  const el = () => fixture.nativeElement as HTMLElement;
  const passkeyButton = () =>
    el().querySelector<HTMLButtonElement>('[data-testid="login-passkey-btn"]');
  const identifierInput = () =>
    el().querySelector<HTMLInputElement>('[data-testid="login-identifier"]');

  afterEach(() => storage.clear());

  it('shows the passkey button when enabled and supported', async () => {
    await setup();
    expect(passkeyButton()?.textContent).toContain('Face ID');
  });

  it('hides the button when the server flag is off or the browser lacks WebAuthn', async () => {
    await setup({ config: { ...CONFIG, passkeyLoginEnabled: false } });
    expect(passkeyButton()).toBeNull();
    TestBed.resetTestingModule();
    await setup({ supported: false });
    expect(passkeyButton()).toBeNull();
  });

  describe('with an identifier remembered on this device', () => {
    const quickButton = () =>
      el().querySelector<HTMLButtonElement>('[data-testid="login-passkey-quick"]');
    const otherAccountLink = () =>
      el().querySelector<HTMLButtonElement>('[data-testid="login-other-account"]');

    beforeEach(() => storage.setItem(PASSKEY_IDENTIFIER_KEY, 'paula@example.test'));

    it('offers one-tap passkey login and hides the form', async () => {
      await setup();
      expect(quickButton()?.textContent).toContain('Face ID');
      expect(el().textContent).toContain('paula@example.test');
      expect(identifierInput()).toBeNull();
      expect(el().querySelector('[data-testid="login-password"]')).toBeNull();
    });

    it('logs in with the remembered identifier without typing', async () => {
      await setup();
      const loginSpy = vi.spyOn(auth, 'loginWithPasskey').mockImplementation(async () => {
        auth.setStateForTesting({ user: USER });
        return true;
      });
      const navigateSpy = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);

      quickButton()?.click();
      await fixture.whenStable();

      expect(loginSpy).toHaveBeenCalledWith('paula@example.test');
      expect(navigateSpy).toHaveBeenCalledWith('/dashboard');
    });

    it('keeps the quick view and shows the error when the passkey login fails', async () => {
      await setup();
      vi.spyOn(auth, 'loginWithPasskey').mockImplementation(async () => {
        auth.setStateForTesting({ user: null });
        return false;
      });
      quickButton()?.click();
      await fixture.whenStable();
      fixture.detectChanges();
      expect(quickButton()).not.toBeNull();
      expect(quickButton()?.disabled).toBe(false);
    });

    it('switches to the full form, prefilled, for another account', async () => {
      await setup();
      otherAccountLink()?.click();
      fixture.detectChanges();
      expect(quickButton()).toBeNull();
      expect(identifierInput()?.value).toBe('paula@example.test');
      expect(el().querySelector('[data-testid="login-password"]')).not.toBeNull();
      expect(passkeyButton()).not.toBeNull();
    });

    it('shows the normal form when passkeys are unavailable', async () => {
      await setup({ supported: false });
      expect(quickButton()).toBeNull();
      expect(identifierInput()).not.toBeNull();
    });
  });

  it('asks for an identifier before starting', async () => {
    await setup();
    const spy = vi.spyOn(auth, 'loginWithPasskey');
    passkeyButton()?.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(spy).not.toHaveBeenCalled();
    expect(el().textContent).toContain('Bitte gib zuerst deine E-Mail-Adresse');
  });

  it('logs in with the typed identifier and navigates to the default route', async () => {
    await setup();
    const loginSpy = vi.spyOn(auth, 'loginWithPasskey').mockImplementation(async () => {
      auth.setStateForTesting({ user: USER });
      return true;
    });
    const navigateSpy = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);

    const input = identifierInput();
    if (!input) throw new Error('identifier input missing');
    input.value = 'paula';
    input.dispatchEvent(new Event('input'));
    passkeyButton()?.click();
    await fixture.whenStable();

    expect(loginSpy).toHaveBeenCalledWith('paula');
    expect(navigateSpy).toHaveBeenCalledWith('/dashboard');
  });
});
