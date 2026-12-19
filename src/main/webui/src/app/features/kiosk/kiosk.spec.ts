import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DirectoryUserDto, UserDto } from '../../core/api.models';
import { AuthService } from '../../core/auth.service';
import type {
  ActivityLogDto,
  CatalogResponseDto,
  DrinkEntryDto,
  MemberStandDto,
} from '../../core/drinks.service';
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
  ...Array.from({ length: 18 }, (_, i) => ({
    id: i + 3,
    displayName: `Mitglied ${String(i + 1).padStart(2, '0')}`,
    avatarColor: '#5856d6',
  })),
];

const CATALOG: CatalogResponseDto = {
  categories: [
    { id: 10, name: 'Bier', color: '#ff9500', sortOrder: 1 },
    { id: 20, name: 'Wein', color: '#af52de', sortOrder: 2 },
  ],
  drinks: [
    {
      id: 100,
      categoryId: 10,
      name: 'Helles',
      priceCents: 250,
      icon: 'sports_bar',
      active: true,
      sortOrder: 1,
    },
    {
      id: 101,
      categoryId: 20,
      name: 'Riesling',
      priceCents: 400,
      icon: 'wine_bar',
      active: true,
      sortOrder: 2,
    },
  ],
};

const ACTIVITY: ActivityLogDto[] = [];

function makeStand(overrides: Partial<MemberStandDto> = {}): MemberStandDto {
  return {
    userId: 2,
    displayName: 'Max',
    avatarColor: '#34c759',
    openEntriesCents: 600,
    openEntriesCount: 3,
    openInvoicesCents: 1200,
    openInvoicesCount: 1,
    totalDueCents: 1800,
    groupedOpenDrinks: [{ label: 'Helles', quantity: 3, unitPriceCents: 200, totalCents: 600 }],
    recentOpenEntries: [
      {
        id: 11,
        label: 'Helles',
        quantity: 1,
        totalCents: 200,
        createdAt: new Date().toISOString(),
        source: 'KIOSK',
      },
    ],
    openInvoices: [
      {
        id: 5,
        invoiceNumber: 'RE-2026-005',
        dueDate: '2026-12-31',
        totalCents: 1200,
        paidCents: 0,
        remainingCents: 1200,
      },
    ],
    ...overrides,
  };
}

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

  it('uses 2-state flow with searchable 20-member grid, live Stand dialog, +1/Undo refresh, and idle auto-reset', () => {
    const el = fixture.nativeElement as HTMLElement;

    // State 1: compact member grid with instant search (>10 members), no drink tiles yet
    expect(el.querySelector('[data-testid="kiosk-drink-plus-100"]')).toBeNull();
    const memberBtns = Array.from(
      el.querySelectorAll<HTMLButtonElement>('[data-testid^="kiosk-member-"]'),
    );
    expect(memberBtns.length).toBe(20);
    expect(memberBtns[0].textContent).toContain('Anna');
    expect(memberBtns[1].textContent).toContain('Max');

    // Filter members by search input
    const searchInput = el.querySelector<HTMLInputElement>('[data-testid="kiosk-search-input"]');
    expect(searchInput).toBeTruthy();
    if (searchInput) {
      searchInput.value = 'max';
      searchInput.dispatchEvent(new Event('input'));
    }
    fixture.detectChanges();
    expect(el.querySelectorAll('[data-testid^="kiosk-member-"]').length).toBe(1);

    // Select Max -> switches to State 2 and fetches live Stand
    el.querySelector<HTMLButtonElement>('[data-testid="kiosk-member-2"]')?.click();
    fixture.detectChanges();

    http.expectOne('/api/balances/member/2').flush(makeStand());
    fixture.detectChanges();

    // Zero raw Material slug text in DOM
    expect(el.textContent).not.toContain('sports_bar');
    expect(el.textContent).not.toContain('wine_bar');
    expect(el.textContent).toContain('18,00 €');

    // Open Stand dialog -> refreshes stand and verifies grouped drinks, recent entries, and open invoices
    el.querySelector<HTMLButtonElement>('[data-testid="kiosk-open-stand"]')?.click();
    fixture.detectChanges();
    http.expectOne('/api/balances/member/2').flush(makeStand());
    fixture.detectChanges();
    const standDialog = el.querySelector('[data-testid="kiosk-stand-dialog"]');
    expect(standDialog).toBeTruthy();
    expect(standDialog?.textContent).toContain('18,00 €');
    expect(standDialog?.textContent).toContain('3× Helles');
    expect(standDialog?.textContent).toContain('RE-2026-005');
    expect(standDialog?.textContent).toContain('31.12.2026');
    expect(standDialog?.textContent).toContain('Kiosk');

    // Close Stand dialog
    el.querySelector<HTMLButtonElement>('[aria-label="Schließen"]')?.click();
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="kiosk-stand-dialog"]')).toBeNull();

    // Tap drink at 10s — resets idle timer and refreshes Stand
    vi.advanceTimersByTime(10_000);
    const drinkPlus = el.querySelector<HTMLButtonElement>('[data-testid="kiosk-drink-plus-100"]');
    expect(drinkPlus).toBeTruthy();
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
    http
      .expectOne('/api/balances/member/2')
      .flush(makeStand({ openEntriesCents: 850, openEntriesCount: 4, totalDueCents: 2050 }));
    fixture.detectChanges();

    expect(el.textContent).toContain('20,50 €');
    expect(toast.toasts().length).toBe(1);
    expect(toast.toasts()[0].action?.label).toBe('Rückgängig');

    // Undo refreshes Stand
    toast.triggerAction(toast.toasts()[0].id);
    http.expectOne('/api/entries/90').flush(null);
    http.expectOne((r) => r.url === '/api/activity').flush(ACTIVITY);
    http.expectOne('/api/balances/member/2').flush(makeStand());
    fixture.detectChanges();
    expect(el.textContent).toContain('18,00 €');

    // Open Stand dialog again, verify idle timer closes BOTH selection and Stand dialog at 20s
    el.querySelector<HTMLButtonElement>('[data-testid="kiosk-open-stand"]')?.click();
    fixture.detectChanges();
    http.expectOne('/api/balances/member/2').flush(makeStand());
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="kiosk-stand-dialog"]')).toBeTruthy();

    // Still active at 19s
    vi.advanceTimersByTime(KIOSK_IDLE_RESET_MS - 1000);
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="kiosk-drink-plus-100"]')).toBeTruthy();
    expect(el.querySelector('[data-testid="kiosk-stand-dialog"]')).toBeTruthy();

    // Cleared at 20s — returns to State 1 AND closes Stand dialog
    vi.advanceTimersByTime(1000);
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="kiosk-drink-plus-100"]')).toBeNull();
    expect(el.querySelector('[data-testid="kiosk-stand-dialog"]')).toBeNull();
    expect(el.querySelector('[data-testid="kiosk-search-input"]')).toBeTruthy();
  });

  it('returns to State 1 immediately when tapping Fertig', () => {
    const el = fixture.nativeElement as HTMLElement;
    el.querySelector<HTMLButtonElement>('[data-testid="kiosk-member-1"]')?.click();
    fixture.detectChanges();
    http.expectOne('/api/balances/member/1').flush(makeStand({ userId: 1, displayName: 'Anna' }));
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="kiosk-change-member"]')).toBeTruthy();
    el.querySelector<HTMLButtonElement>('[data-testid="kiosk-change-member"]')?.click();
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="kiosk-drink-plus-100"]')).toBeNull();
    expect(el.querySelectorAll('[data-testid^="kiosk-member-"]').length).toBe(20);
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
