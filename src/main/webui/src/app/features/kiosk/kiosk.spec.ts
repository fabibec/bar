import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DirectoryUserDto, UserDto } from '../../core/api.models';
import { AuthService } from '../../core/auth.service';
import type { CatalogResponseDto, DrinkEntryDto, MemberStandDto } from '../../core/drinks.service';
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
    { id: 30, name: 'Softdrinks', color: '#007aff', sortOrder: 3 },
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
    {
      id: 102,
      categoryId: 10,
      name: 'Pils',
      priceCents: 250,
      icon: 'beer',
      active: true,
      sortOrder: 3,
    },
    {
      id: 103,
      categoryId: 30,
      name: 'Spezi',
      priceCents: 180,
      icon: '🥤',
      active: true,
      sortOrder: 4,
    },
    {
      id: 104,
      categoryId: 30,
      name: 'Wasser',
      priceCents: 150,
      icon: 'water_drop',
      active: true,
      sortOrder: 5,
    },
    {
      id: 105,
      categoryId: 30,
      name: 'Cola',
      priceCents: 200,
      icon: null,
      active: true,
      sortOrder: 6,
    },
    {
      id: 106,
      categoryId: 20,
      name: 'Weißweinschorle',
      priceCents: 350,
      icon: 'wine',
      active: true,
      sortOrder: 7,
    },
  ],
  popularDrinkIds: [103, 102],
};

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
    favoriteDrinkIds: [106, 100],
    groupedOpenDrinks: [
      { drinkId: 100, label: 'Helles', quantity: 3, unitPriceCents: 200, totalCents: 600 },
    ],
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
    http.expectNone((r) => r.url === '/api/activity');
    fixture.detectChanges();
  });

  afterEach(() => {
    toast.clear();
    http.verify();
    vi.useRealTimers();
  });

  it('uses 2-state flow with Favoriten default tab, icon-free tiles, live open count badges on +1/-1/Undo, Stand dialog, and idle auto-reset', () => {
    const el = fixture.nativeElement as HTMLElement;

    // State 1: compact member grid with instant search (>10 members), unpaginated, no drink tiles yet
    expect(el.querySelector('header [aria-live="polite"]')).toBeNull();
    expect(el.querySelector('[data-testid="kiosk-drink-plus-100"]')).toBeNull();
    expect(el.querySelector('z-pagination')).toBeNull();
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

    // Favoriten tab selected by default, no Alle tab, scrollbar-none applied
    const tablist = el.querySelector<HTMLElement>('[role="tablist"]');
    expect(tablist?.classList.contains('scrollbar-none')).toBe(true);

    const tabs = Array.from(el.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    expect(tabs[0]?.textContent?.trim()).toBe('Favoriten');
    expect(tabs[0]?.getAttribute('aria-selected')).toBe('true');
    expect(tabs.some((tab) => tab.textContent?.trim() === 'Alle')).toBe(false);

    // Personal [106, 100], popular [103, 102], catalog [101, 104] -> 6 tiles
    const tileButtons = Array.from(
      el.querySelectorAll<HTMLButtonElement>('[data-testid^="kiosk-drink-plus-"]'),
    );
    expect(tileButtons.map((btn) => btn.getAttribute('data-testid'))).toEqual([
      'kiosk-drink-plus-106',
      'kiosk-drink-plus-100',
      'kiosk-drink-plus-103',
      'kiosk-drink-plus-102',
      'kiosk-drink-plus-101',
      'kiosk-drink-plus-104',
    ]);

    // Zero drink icons, SVGs, emojis, or raw Material slug text inside drink tiles
    for (const tileBtn of tileButtons) {
      expect(tileBtn.querySelector('svg')).toBeNull();
      expect(tileBtn.textContent).not.toContain('🥤');
      expect(tileBtn.textContent).not.toContain('sports_bar');
      expect(tileBtn.textContent).not.toContain('wine_bar');
    }

    // Live open count badge shows 3× for Helles
    expect(el.querySelector('[data-testid="drink-open-count-100"]')?.textContent?.trim()).toBe(
      '3×',
    );
    expect(el.querySelector('[data-testid="drink-open-count-103"]')).toBeNull();
    expect(el.textContent).toContain('18,00 €');

    // Switch to Wein category tab and back to Favoriten
    const weinTab = tabs.find((tab) => tab.textContent?.trim() === 'Wein');
    weinTab?.click();
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="kiosk-drink-plus-101"]')).toBeTruthy();
    expect(el.querySelector('[data-testid="kiosk-drink-plus-106"]')).toBeTruthy();
    expect(el.querySelector('[data-testid="kiosk-drink-plus-100"]')).toBeNull();

    tabs[0]?.click();
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="kiosk-drink-plus-100"]')).toBeTruthy();

    // Open Stand dialog -> refreshes stand and verifies grouped drinks, recent entries, and open invoices
    el.querySelector<HTMLButtonElement>('[data-testid="kiosk-open-stand"]')?.click();
    fixture.detectChanges();
    http.expectOne('/api/balances/member/2').flush(makeStand());
    fixture.detectChanges();
    const standDialog = el.querySelector<HTMLElement>('[data-testid="kiosk-stand-dialog"]');
    expect(standDialog).toBeTruthy();
    expect(standDialog?.className).not.toContain('overflow-y-auto');
    expect(standDialog?.className).not.toContain('max-h-');
    expect(el.querySelector('z-pagination')).toBeNull();
    expect(standDialog?.textContent).toContain('18,00 €');
    expect(standDialog?.textContent).toContain('3× Helles');
    expect(standDialog?.textContent).toContain('RE-2026-005');
    expect(standDialog?.textContent).toContain('31.12.2026');
    expect(standDialog?.textContent).toContain('Kiosk');

    // Close Stand dialog
    el.querySelector<HTMLButtonElement>('[aria-label="Schließen"]')?.click();
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="kiosk-stand-dialog"]')).toBeNull();

    // Tap drink at 10s — resets idle timer and increments open count badge to 4×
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
    http.expectNone((r) => r.url === '/api/activity');
    http.expectOne('/api/balances/member/2').flush(
      makeStand({
        openEntriesCents: 850,
        openEntriesCount: 4,
        totalDueCents: 2050,
        groupedOpenDrinks: [
          { drinkId: 100, label: 'Helles', quantity: 4, unitPriceCents: 250, totalCents: 850 },
        ],
      }),
    );
    fixture.detectChanges();

    expect(el.textContent).toContain('20,50 €');
    expect(el.querySelector('[data-testid="drink-open-count-100"]')?.textContent?.trim()).toBe(
      '4×',
    );
    expect(toast.toasts().length).toBe(1);
    expect(toast.toasts()[0].action?.label).toBe('Rückgängig');

    // Undo refreshes Stand and restores 3× badge
    toast.triggerAction(toast.toasts()[0].id);
    http.expectOne('/api/entries/90').flush(null);
    http.expectNone((r) => r.url === '/api/activity');
    http.expectOne('/api/balances/member/2').flush(makeStand());
    fixture.detectChanges();
    expect(el.textContent).toContain('18,00 €');
    expect(el.querySelector('[data-testid="drink-open-count-100"]')?.textContent?.trim()).toBe(
      '3×',
    );

    // Tap -1 decrements badge to 2×
    el.querySelector<HTMLButtonElement>('[data-testid="kiosk-drink-minus-100"]')?.click();
    const minusReq = http.expectOne('/api/entries');
    expect(minusReq.request.body).toEqual({
      targetUserId: 2,
      drinkId: 100,
      quantity: -1,
      source: 'KIOSK',
    });
    minusReq.flush({ ...entry, id: 91, quantity: -1, totalCents: -250 });
    http.expectNone((r) => r.url === '/api/activity');
    http.expectOne('/api/balances/member/2').flush(
      makeStand({
        openEntriesCents: 400,
        openEntriesCount: 2,
        totalDueCents: 1600,
        groupedOpenDrinks: [
          { drinkId: 100, label: 'Helles', quantity: 2, unitPriceCents: 200, totalCents: 400 },
        ],
      }),
    );
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="drink-open-count-100"]')?.textContent?.trim()).toBe(
      '2×',
    );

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
      { error: { code: 'pin_rate_limited', message: 'Too many failed PIN attempts' } },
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

  it('disables minus button when open count is 0 and blocks negative booking below 0', () => {
    const el = fixture.nativeElement as HTMLElement;
    el.querySelector<HTMLButtonElement>('[data-testid="kiosk-member-2"]')?.click();
    fixture.detectChanges();
    http.expectOne('/api/balances/member/2').flush(makeStand());
    fixture.detectChanges();

    // Helles (100) has 3× open -> enabled; Spezi (103) has 0× open -> disabled
    const hellesMinus = el.querySelector<HTMLButtonElement>(
      '[data-testid="kiosk-drink-minus-100"]',
    );
    const speziMinus = el.querySelector<HTMLButtonElement>('[data-testid="kiosk-drink-minus-103"]');
    expect(hellesMinus?.disabled).toBe(false);
    expect(speziMinus?.disabled).toBe(true);

    // Attempt click + programmatic call at 0 -> zero POST /api/entries requests
    speziMinus?.click();
    const comp = fixture.componentInstance as unknown as {
      bookDrink: (drink: (typeof CATALOG.drinks)[number], delta: 1 | -1) => void;
    };
    comp.bookDrink(CATALOG.drinks[3], -1);
    fixture.detectChanges();

    http.expectNone('/api/entries');
  });

  it('supports Freie Ausgabe dialog with quick preset, validation, KIOSK submission, stand refresh, Undo toast, and idle close', () => {
    const el = fixture.nativeElement as HTMLElement;
    el.querySelector<HTMLButtonElement>('[data-testid="kiosk-member-2"]')?.click();
    fixture.detectChanges();
    http.expectOne('/api/balances/member/2').flush(makeStand());
    fixture.detectChanges();

    // Open Freie Ausgabe dialog
    const openBtn = el.querySelector<HTMLButtonElement>('[data-testid="kiosk-open-custom-entry"]');
    expect(openBtn).toBeTruthy();
    openBtn?.click();
    fixture.detectChanges();

    const dialogBody = el.querySelector<HTMLElement>('[data-testid="kiosk-custom-dialog"]');
    expect(dialogBody).toBeTruthy();
    expect(dialogBody?.className).not.toContain('overflow-y-auto');
    expect(dialogBody?.className).not.toContain('max-h-');

    const labelInput = el.querySelector<HTMLInputElement>('[data-testid="kiosk-custom-label"]');
    const priceInput = el.querySelector<HTMLInputElement>('[data-testid="kiosk-custom-price"]');
    const qtyInput = el.querySelector<HTMLInputElement>('[data-testid="kiosk-custom-qty"]');
    const submitBtn = el.querySelector<HTMLButtonElement>('[data-testid="kiosk-custom-submit"]');
    expect(labelInput && priceInput && qtyInput && submitBtn).toBeTruthy();
    expect(qtyInput?.getAttribute('min')).toBe('1');
    expect(qtyInput?.getAttribute('max')).toBe('20');

    // Empty label rejected
    submitBtn?.click();
    fixture.detectChanges();
    http.expectNone('/api/entries');
    expect(el.textContent).toContain('Bezeichnung');

    // Apply quick preset 'Chips'
    el.querySelector<HTMLButtonElement>('[data-testid="kiosk-custom-preset-chips"]')?.click();
    fixture.detectChanges();
    expect(labelInput?.value).toBe('Chips');

    // Invalid price rejected
    if (priceInput) {
      priceInput.value = '-2,50';
      priceInput.dispatchEvent(new Event('input'));
    }
    fixture.detectChanges();
    submitBtn?.click();
    fixture.detectChanges();
    http.expectNone('/api/entries');
    expect(el.textContent).toContain('gültigen Betrag');

    // Invalid quantities rejected
    if (priceInput && qtyInput) {
      priceInput.value = '2,50';
      priceInput.dispatchEvent(new Event('input'));
      for (const badQty of ['0', '-2', '21', '1.5']) {
        qtyInput.value = badQty;
        qtyInput.dispatchEvent(new Event('input'));
        fixture.detectChanges();
        submitBtn?.click();
        fixture.detectChanges();
        http.expectNone('/api/entries');
        expect(el.textContent).toContain('Anzahl');
      }
      qtyInput.value = '1';
      qtyInput.dispatchEvent(new Event('input'));
    }
    fixture.detectChanges();

    // Valid submit -> POST /api/entries with KIOSK source
    submitBtn?.click();
    const req = http.expectOne('/api/entries');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({
      targetUserId: 2,
      quantity: 1,
      source: 'KIOSK',
      customLabel: 'Chips',
      customPriceCents: 250,
    });
    req.flush({
      id: 120,
      targetUserId: 2,
      targetDisplayName: 'Max',
      actorUserId: 1,
      actorDisplayName: 'Fabi',
      drinkId: null,
      label: 'Chips',
      quantity: 1,
      unitPriceCents: 250,
      totalCents: 250,
      source: 'KIOSK',
      note: null,
      invoiceId: null,
      createdAt: new Date().toISOString(),
    });
    http.expectNone((r) => r.url === '/api/activity');
    http.expectOne('/api/balances/member/2').flush(
      makeStand({
        openEntriesCents: 850,
        openEntriesCount: 4,
        totalDueCents: 2050,
      }),
    );
    fixture.detectChanges();

    // Dialog closes, stand updates, and Undo toast appears
    expect(el.querySelector('[data-testid="kiosk-custom-dialog"]')).toBeNull();
    expect(el.textContent).toContain('20,50 €');
    expect(toast.toasts().length).toBe(1);
    expect(toast.toasts()[0].message).toBe('+1× Chips für Max');
    expect(toast.toasts()[0].action?.label).toBe('Rückgängig');

    // Undo deletes custom entry and refreshes stand
    toast.triggerAction(toast.toasts()[0].id);
    const delReq = http.expectOne('/api/entries/120');
    expect(delReq.request.method).toBe('DELETE');
    delReq.flush(null);
    http.expectNone((r) => r.url === '/api/activity');
    http.expectOne('/api/balances/member/2').flush(makeStand());
    fixture.detectChanges();
    expect(el.textContent).toContain('18,00 €');

    // Open Freie Ausgabe again, advance past idle timeout -> dialog closes automatically
    el.querySelector<HTMLButtonElement>('[data-testid="kiosk-open-custom-entry"]')?.click();
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="kiosk-custom-dialog"]')).toBeTruthy();

    vi.advanceTimersByTime(KIOSK_IDLE_RESET_MS);
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="kiosk-custom-dialog"]')).toBeNull();
    expect(el.querySelector('[data-testid="kiosk-search-input"]')).toBeTruthy();
  });
});
