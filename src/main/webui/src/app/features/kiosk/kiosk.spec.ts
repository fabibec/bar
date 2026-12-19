import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DirectoryUserDto, UserDto } from '../../core/api.models';
import { AuthService } from '../../core/auth.service';
import type { ActivityLogDto, CatalogResponseDto, DrinkEntryDto } from '../../core/drinks.service';
import { ToastService } from '../../core/toast.service';
import { KIOSK_IDLE_RESET_MS, KioskComponent } from './kiosk';

const MEMBER_USER: UserDto = {
  id: 1,
  username: 'fabi',
  displayName: 'Fabi',
  email: 'fabi@example.com',
  avatarColor: '#007aff',
  active: true,
  roles: ['member'],
  createdAt: '2026-12-01T10:00:00Z',
};

const DIRECTORY: DirectoryUserDto[] = [
  { id: 2, displayName: 'Max', avatarColor: '#34c759' },
  { id: 1, displayName: 'Anna', avatarColor: '#ff9500' },
];

const CATALOG: CatalogResponseDto = {
  categories: [{ id: 10, name: 'Bier', color: '#ff9500', sortOrder: 1 }],
  drinks: [
    {
      id: 100,
      categoryId: 10,
      name: 'Helles',
      priceCents: 250,
      icon: '🍺',
      active: true,
      sortOrder: 1,
    },
  ],
};

const ACTIVITY: ActivityLogDto[] = [];

describe('KioskComponent', () => {
  let fixture: ComponentFixture<KioskComponent>;
  let http: HttpTestingController;
  let toast: ToastService;
  let router: Router;
  let auth: AuthService;

  beforeEach(async () => {
    vi.useFakeTimers();
    await TestBed.configureTestingModule({
      imports: [KioskComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();

    auth = TestBed.inject(AuthService);
    auth.setStateForTesting({
      config: {
        authMode: 'dev',
        zitadelIssuer: '',
        zitadelClientId: '',
        zitadelScope: '',
        barName: 'Kellerbar',
      },
      user: MEMBER_USER,
      devUserId: 1,
    });

    router = TestBed.inject(Router);
    vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);

    toast = TestBed.inject(ToastService);
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(KioskComponent);
    fixture.detectChanges();

    http.expectOne('/api/users/directory').flush(DIRECTORY);
    http.expectOne('/api/catalog').flush(CATALOG);
    http.expectOne((r) => r.url === '/api/activity').flush(ACTIVITY);
    fixture.detectChanges();
  });

  afterEach(() => {
    toast.clear();
    http.verify();
    vi.useRealTimers();
  });

  it('sorts directory alphabetically, forces KIOSK source, and resets selected member after 20s idle', () => {
    const el = fixture.nativeElement as HTMLElement;
    const memberBtns = Array.from(
      el.querySelectorAll<HTMLButtonElement>('[data-testid^="kiosk-member-"]'),
    );
    expect(memberBtns.length).toBe(2);
    expect(memberBtns[0].textContent).toContain('Anna');
    expect(memberBtns[1].textContent).toContain('Max');

    // Drink tile disabled before selecting member
    const drinkPlus = el.querySelector<HTMLButtonElement>('[data-testid="kiosk-drink-plus-100"]');
    expect(drinkPlus?.disabled).toBe(true);

    // Select Max
    el.querySelector<HTMLButtonElement>('[data-testid="kiosk-member-2"]')?.click();
    fixture.detectChanges();
    expect(drinkPlus?.disabled).toBe(false);

    // Tap drink at 10s — should reset idle timer
    vi.advanceTimersByTime(10_000);
    drinkPlus?.click();

    const req = http.expectOne('/api/entries');
    expect(req.request.body).toEqual({
      targetUserId: 2,
      drinkId: 100,
      quantity: 1,
      source: 'KIOSK',
    });
    const entry: DrinkEntryDto = {
      id: 90,
      targetUserId: 2,
      targetDisplayName: 'Max',
      actorUserId: 1,
      actorDisplayName: 'Fabi',
      drinkId: 100,
      label: 'Helles',
      quantity: 1,
      unitPriceCents: 250,
      totalCents: 250,
      source: 'KIOSK',
      note: null,
      invoiceId: null,
      createdAt: new Date().toISOString(),
    };
    req.flush(entry);
    http.expectOne((r) => r.url === '/api/activity').flush(ACTIVITY);
    fixture.detectChanges();

    expect(toast.toasts().length).toBe(1);
    expect(toast.toasts()[0].action?.label).toBe('Rückgängig');

    // Still selected 19s after last tap
    vi.advanceTimersByTime(KIOSK_IDLE_RESET_MS - 1000);
    fixture.detectChanges();
    expect(
      el.querySelector<HTMLButtonElement>('[data-testid="kiosk-drink-plus-100"]')?.disabled,
    ).toBe(false);

    // Cleared at 20s after last tap
    vi.advanceTimersByTime(1000);
    fixture.detectChanges();
    expect(
      el.querySelector<HTMLButtonElement>('[data-testid="kiosk-drink-plus-100"]')?.disabled,
    ).toBe(true);
  });

  it('unlocks kiosk exit modal on valid PIN and shows error on invalid PIN and 429', () => {
    const el = fixture.nativeElement as HTMLElement;
    el.querySelector<HTMLButtonElement>('[data-testid="kiosk-exit-trigger"]')?.click();
    fixture.detectChanges();

    const pressDigit = (d: string) => {
      el.querySelector<HTMLButtonElement>(`[data-testid="pin-key-${d}"]`)?.click();
    };
    const submitPin = () => {
      el.querySelector<HTMLButtonElement>('[data-testid="pin-submit"]')?.click();
    };

    // Invalid PIN
    pressDigit('1');
    pressDigit('2');
    pressDigit('3');
    pressDigit('4');
    fixture.detectChanges();
    submitPin();

    const failReq = http.expectOne('/api/kiosk/verify-pin');
    expect(failReq.request.body).toEqual({ pin: '1234' });
    failReq.flush({ valid: false, pinConfigured: true, attemptsRemaining: 3 });
    fixture.detectChanges();
    expect(el.textContent).toContain('3');
    expect(router.navigateByUrl).not.toHaveBeenCalled();

    // 429 rate limited
    pressDigit('9');
    pressDigit('9');
    pressDigit('9');
    pressDigit('9');
    fixture.detectChanges();
    submitPin();

    const rateReq = http.expectOne('/api/kiosk/verify-pin');
    rateReq.flush(
      { code: 'pin_rate_limited', message: 'Too many failed PIN attempts' },
      { status: 429, statusText: 'Too Many Requests' },
    );
    fixture.detectChanges();
    expect(el.textContent).toContain('Zu viele');
    expect(router.navigateByUrl).not.toHaveBeenCalled();

    // Valid PIN
    pressDigit('4');
    pressDigit('3');
    pressDigit('2');
    pressDigit('1');
    fixture.detectChanges();
    submitPin();

    const okReq = http.expectOne('/api/kiosk/verify-pin');
    okReq.flush({ valid: true, pinConfigured: true });
    fixture.detectChanges();
    expect(router.navigateByUrl).toHaveBeenCalledWith('/dashboard');
  });

  it('redirects kiosk-only user to /login when pinConfigured is false', () => {
    auth.setStateForTesting({
      user: { ...MEMBER_USER, roles: ['kiosk'] },
    });
    const el = fixture.nativeElement as HTMLElement;
    el.querySelector<HTMLButtonElement>('[data-testid="kiosk-exit-trigger"]')?.click();
    fixture.detectChanges();

    for (const d of ['0', '0', '0', '0']) {
      el.querySelector<HTMLButtonElement>(`[data-testid="pin-key-${d}"]`)?.click();
    }
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('[data-testid="pin-submit"]')?.click();

    http.expectOne('/api/kiosk/verify-pin').flush({ valid: true, pinConfigured: false });
    expect(router.navigateByUrl).toHaveBeenCalledWith('/login');
  });
});
