import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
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
import { DrinksComponent } from './drinks';

const CURRENT_USER: UserDto = {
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
  { id: 1, displayName: 'Fabi', avatarColor: '#007aff' },
  { id: 2, displayName: 'Max Mustermann', avatarColor: '#34c759' },
  ...Array.from({ length: 20 }, (_, i) => ({
    id: i + 3,
    displayName: `Gast ${String(i + 1).padStart(2, '0')}`,
    avatarColor: '#5856d6',
  })),
];

const CATALOG: CatalogResponseDto = {
  categories: [
    { id: 10, name: 'Bier', color: '#ff9500', sortOrder: 1 },
    { id: 20, name: 'Softdrinks', color: '#007aff', sortOrder: 2 },
    { id: 30, name: 'Shots', color: '#ff3b30', sortOrder: 3 },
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
      name: 'Spezi',
      priceCents: 180,
      icon: '🥤',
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
      categoryId: 20,
      name: 'Wasser',
      priceCents: 150,
      icon: 'water_drop',
      active: true,
      sortOrder: 4,
    },
    {
      id: 104,
      categoryId: 20,
      name: 'Apfelschorle',
      priceCents: 200,
      icon: null,
      active: true,
      sortOrder: 5,
    },
    {
      id: 105,
      categoryId: 30,
      name: 'Jägermeister',
      priceCents: 200,
      icon: 'liquor',
      active: true,
      sortOrder: 6,
    },
    {
      id: 106,
      categoryId: 30,
      name: 'Mexikaner',
      priceCents: 200,
      icon: 'flame',
      active: true,
      sortOrder: 7,
    },
  ],
  popularDrinkIds: [101, 102],
};

const ACTIVITY: ActivityLogDto[] = [
  {
    id: 1,
    category: 'DRINK',
    action: 'entry_created',
    actorUserId: 1,
    actorDisplayName: 'Fabi',
    targetUserId: 2,
    targetDisplayName: 'Max Mustermann',
    summary: '+1× Helles',
    metadataJson: null,
    source: 'KIOSK',
    createdAt: new Date().toISOString(),
  },
];

function makeStand(
  userId: number,
  displayName: string,
  overrides: Partial<MemberStandDto> = {},
): MemberStandDto {
  return {
    userId,
    displayName,
    avatarColor: '#007aff',
    openEntriesCents: 500,
    openEntriesCount: 2,
    openInvoicesCents: 0,
    openInvoicesCount: 0,
    totalDueCents: 500,
    favoriteDrinkIds: [106, 100],
    groupedOpenDrinks: [
      { drinkId: 100, label: 'Helles', quantity: 2, unitPriceCents: 250, totalCents: 500 },
    ],
    recentOpenEntries: [],
    openInvoices: [],
    ...overrides,
  };
}

describe('DrinksComponent', () => {
  let fixture: ComponentFixture<DrinksComponent>;
  let http: HttpTestingController;
  let toast: ToastService;

  beforeEach(async () => {
    vi.useFakeTimers();
    await TestBed.configureTestingModule({
      imports: [DrinksComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();

    const auth = TestBed.inject(AuthService);
    auth.setStateForTesting({
      config: {
        authMode: 'dev',
        zitadelIssuer: '',
        zitadelClientId: '',
        zitadelScope: '',
        barName: 'Kellerbar',
      },
      user: CURRENT_USER,
      devUserId: 1,
    });

    toast = TestBed.inject(ToastService);
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(DrinksComponent);
    fixture.detectChanges();

    http.expectOne('/api/users/directory').flush(DIRECTORY);
    http.expectOne('/api/catalog').flush(CATALOG);
    http.expectOne((r) => r.url === '/api/activity').flush(ACTIVITY);
    http.expectOne('/api/balances/member/1').flush(makeStand(1, 'Fabi'));
    fixture.detectChanges();
  });

  afterEach(() => {
    toast.clear();
    http.verify();
    vi.useRealTimers();
  });

  it('defaults to Favoriten tab (no Alle tab), hides scrollbars, renders icon-free tiles, and shows live open counts', () => {
    const el = fixture.nativeElement as HTMLElement;

    const tablist = el.querySelector<HTMLElement>('[role="tablist"]');
    expect(tablist?.classList.contains('scrollbar-none')).toBe(true);

    const tabs = Array.from(el.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
    expect(tabs[0]?.textContent?.trim()).toBe('Favoriten');
    expect(tabs[0]?.getAttribute('aria-selected')).toBe('true');
    expect(tabs.some((tab) => tab.textContent?.trim() === 'Alle')).toBe(false);

    // 7 active drinks in catalog -> Favoriten shows top 6: personal [106, 100], popular [101, 102], catalog [103, 104]
    const tileButtons = Array.from(
      el.querySelectorAll<HTMLButtonElement>('[data-testid^="drink-plus-"]'),
    );
    expect(tileButtons.map((btn) => btn.getAttribute('data-testid'))).toEqual([
      'drink-plus-106',
      'drink-plus-100',
      'drink-plus-101',
      'drink-plus-102',
      'drink-plus-103',
      'drink-plus-104',
    ]);

    // No drink icons, no SVGs, no emojis, and no raw slug strings inside drink tiles
    for (const tileBtn of tileButtons) {
      expect(tileBtn.querySelector('svg')).toBeNull();
      expect(tileBtn.textContent).not.toContain('🥤');
      expect(tileBtn.textContent).not.toContain('sports_bar');
      expect(tileBtn.textContent).not.toContain('liquor');
    }

    // Live open drink count pill shows 2× on Helles, none on Spezi
    expect(el.querySelector('[data-testid="drink-open-count-100"]')?.textContent?.trim()).toBe(
      '2×',
    );
    expect(el.querySelector('[data-testid="drink-open-count-101"]')).toBeNull();

    const pickerTrigger = el.querySelector<HTMLButtonElement>('[data-testid="open-person-picker"]');
    expect(pickerTrigger?.textContent).toContain('22');

    const standPill = el.querySelector<HTMLButtonElement>('[data-testid="drinks-open-stand"]');
    expect(standPill?.textContent).toContain('5,00 €');
  });

  it('filters 22 members inside searchable picker dialog, selects friend, and updates live open count badge on +1/-1/Undo', () => {
    const el = fixture.nativeElement as HTMLElement;

    // Open searchable member picker -> paginated at 8 per page
    el.querySelector<HTMLButtonElement>('[data-testid="open-person-picker"]')?.click();
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="person-picker-dialog"]')).toBeTruthy();
    const initialCards = el.querySelectorAll('[data-testid^="person-picker-option-"]');
    expect(initialCards.length).toBe(8);
    expect(
      el
        .querySelector('[data-testid="person-picker-pagination"] [data-testid="pagination-status"]')
        ?.textContent?.trim(),
    ).toBe('1–8 von 22 Personen');

    // Filter down to Max Mustermann
    const searchInput = el.querySelector<HTMLInputElement>('[data-testid="person-picker-search"]');
    expect(searchInput).toBeTruthy();
    if (searchInput) {
      searchInput.value = 'mustermann';
      searchInput.dispatchEvent(new Event('input'));
    }
    fixture.detectChanges();

    const filteredCards = el.querySelectorAll<HTMLButtonElement>(
      '[data-testid^="person-picker-option-"]',
    );
    expect(filteredCards.length).toBe(1);
    expect(filteredCards[0].textContent).toContain('Max Mustermann');

    // Select Max -> closes dialog and loads Max's live stand
    filteredCards[0].click();
    fixture.detectChanges();

    const maxStandBase = makeStand(2, 'Max Mustermann', {
      openEntriesCents: 250,
      openEntriesCount: 1,
      openInvoicesCents: 1000,
      openInvoicesCount: 1,
      totalDueCents: 1250,
      favoriteDrinkIds: [100],
      groupedOpenDrinks: [
        { drinkId: 100, label: 'Helles', quantity: 1, unitPriceCents: 250, totalCents: 250 },
      ],
      openInvoices: [
        {
          id: 9,
          invoiceNumber: 'RE-2026-009',
          dueDate: '2026-12-31',
          totalCents: 1000,
          paidCents: 0,
          remainingCents: 1000,
        },
      ],
    });
    http.expectOne('/api/balances/member/2').flush(maxStandBase);
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="person-picker-dialog"]')).toBeNull();
    expect(el.textContent).toContain('Buchen für Max Mustermann');
    expect(el.querySelector('[data-testid="drinks-open-stand"]')?.textContent).toContain('12,50 €');
    expect(el.querySelector('[data-testid="drink-open-count-100"]')?.textContent?.trim()).toBe(
      '1×',
    );

    // Open stand dialog -> refreshes live stand and inspect grouped drinks + open invoice
    el.querySelector<HTMLButtonElement>('[data-testid="drinks-open-stand"]')?.click();
    fixture.detectChanges();
    http.expectOne('/api/balances/member/2').flush(maxStandBase);
    fixture.detectChanges();
    const standDialog = el.querySelector('[data-testid="drinks-stand-dialog"]');
    expect(standDialog).toBeTruthy();
    expect(standDialog?.textContent).toContain('12,50 €');
    expect(standDialog?.textContent).toContain('1× Helles');
    expect(standDialog?.textContent).toContain('RE-2026-009');
    expect(standDialog?.textContent).toContain('31.12.2026');

    // Close stand dialog
    el.querySelector<HTMLButtonElement>('[aria-label="Schließen"]')?.click();
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="drinks-stand-dialog"]')).toBeNull();

    // Book +1 Helles -> open count badge increments to 2×
    el.querySelector<HTMLButtonElement>('[data-testid="drink-plus-100"]')?.click();
    const plusReq = http.expectOne('/api/entries');
    expect(plusReq.request.method).toBe('POST');
    expect(plusReq.request.body).toEqual({
      targetUserId: 2,
      drinkId: 100,
      quantity: 1,
      source: 'APP',
    });
    const entry: DrinkEntryDto = {
      id: 55,
      targetUserId: 2,
      targetDisplayName: 'Max Mustermann',
      actorUserId: 1,
      actorDisplayName: 'Fabi',
      drinkId: 100,
      label: 'Helles',
      quantity: 1,
      unitPriceCents: 250,
      totalCents: 250,
      source: 'APP',
      note: null,
      invoiceId: null,
      createdAt: new Date().toISOString(),
    };
    plusReq.flush(entry);
    http.expectOne((r) => r.url === '/api/activity').flush(ACTIVITY);
    http.expectOne('/api/balances/member/2').flush(
      makeStand(2, 'Max Mustermann', {
        openEntriesCents: 500,
        openEntriesCount: 2,
        totalDueCents: 1500,
        favoriteDrinkIds: [100],
        groupedOpenDrinks: [
          { drinkId: 100, label: 'Helles', quantity: 2, unitPriceCents: 250, totalCents: 500 },
        ],
      }),
    );
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="drinks-open-stand"]')?.textContent).toContain('15,00 €');
    expect(el.querySelector('[data-testid="drink-open-count-100"]')?.textContent?.trim()).toBe(
      '2×',
    );
    expect(toast.toasts()[0].message).toBe('+1× Helles für Max Mustermann');
    expect(toast.toasts()[0].action?.label).toBe('Rückgängig');

    // Trigger Undo -> open count badge decrements back to 1×
    toast.triggerAction(toast.toasts()[0].id);
    const delReq = http.expectOne('/api/entries/55');
    expect(delReq.request.method).toBe('DELETE');
    delReq.flush(null);
    http.expectOne((r) => r.url === '/api/activity').flush(ACTIVITY);
    http.expectOne('/api/balances/member/2').flush(maxStandBase);
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="drinks-open-stand"]')?.textContent).toContain('12,50 €');
    expect(el.querySelector('[data-testid="drink-open-count-100"]')?.textContent?.trim()).toBe(
      '1×',
    );

    // Book -1 Helles -> open count drops to 0 and badge disappears
    el.querySelector<HTMLButtonElement>('[data-testid="drink-minus-100"]')?.click();
    const minusReq = http.expectOne('/api/entries');
    expect(minusReq.request.body).toEqual({
      targetUserId: 2,
      drinkId: 100,
      quantity: -1,
      source: 'APP',
    });
    minusReq.flush({ ...entry, id: 56, quantity: -1, totalCents: -250 });
    http.expectOne((r) => r.url === '/api/activity').flush(ACTIVITY);
    http.expectOne('/api/balances/member/2').flush(
      makeStand(2, 'Max Mustermann', {
        openEntriesCents: 0,
        openEntriesCount: 0,
        totalDueCents: 1000,
        favoriteDrinkIds: [100],
        groupedOpenDrinks: [],
      }),
    );
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="drinks-open-stand"]')?.textContent).toContain('10,00 €');
    expect(el.querySelector('[data-testid="drink-open-count-100"]')).toBeNull();
    expect(el.querySelector<HTMLButtonElement>('[data-testid="drink-minus-100"]')?.disabled).toBe(
      true,
    );
  });

  it('disables minus button when open count is 0 and blocks negative booking below 0', () => {
    const el = fixture.nativeElement as HTMLElement;

    // Helles (100) has open count 2 -> minus enabled; Spezi (101) has open count 0 -> minus disabled
    const hellesMinus = el.querySelector<HTMLButtonElement>('[data-testid="drink-minus-100"]');
    const speziMinus = el.querySelector<HTMLButtonElement>('[data-testid="drink-minus-101"]');
    expect(hellesMinus?.disabled).toBe(false);
    expect(speziMinus?.disabled).toBe(true);

    // Clicking disabled button and calling bookDrink directly at 0 sends zero POST /api/entries
    speziMinus?.click();
    const comp = fixture.componentInstance as unknown as {
      bookDrink: (drink: (typeof CATALOG.drinks)[number], delta: 1 | -1) => void;
    };
    comp.bookDrink(CATALOG.drinks[1], -1);
    fixture.detectChanges();

    http.expectNone('/api/entries');
  });

  it('rejects invalid custom euro strings and quantities and submits valid custom entry with stand refresh', () => {
    const el = fixture.nativeElement as HTMLElement;
    el.querySelector<HTMLButtonElement>('[data-testid="open-custom-entry"]')?.click();
    fixture.detectChanges();

    const labelInput = el.querySelector<HTMLInputElement>('[data-testid="custom-label"]');
    const priceInput = el.querySelector<HTMLInputElement>('[data-testid="custom-price"]');
    const qtyInput = el.querySelector<HTMLInputElement>('[data-testid="custom-qty"]');
    const submitBtn = el.querySelector<HTMLButtonElement>('[data-testid="custom-submit"]');
    expect(labelInput && priceInput && qtyInput && submitBtn).toBeTruthy();
    expect(qtyInput?.getAttribute('min')).toBe('1');
    expect(qtyInput?.getAttribute('max')).toBe('20');

    if (labelInput && priceInput) {
      labelInput.value = 'Chips';
      labelInput.dispatchEvent(new Event('input'));
      priceInput.value = '-2,50';
      priceInput.dispatchEvent(new Event('input'));
    }
    fixture.detectChanges();
    submitBtn?.click();
    fixture.detectChanges();

    http.expectNone('/api/entries');
    expect(el.textContent).toContain('gültigen Betrag');

    // Invalid quantities (0, negative, >20, decimal) must be rejected
    if (priceInput && qtyInput) {
      priceInput.value = '3,50';
      priceInput.dispatchEvent(new Event('input'));
      for (const badQty of ['0', '-1', '21', '1.5', 'abc']) {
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
    submitBtn?.click();

    const req = http.expectOne('/api/entries');
    expect(req.request.body).toEqual({
      targetUserId: 1,
      customLabel: 'Chips',
      customPriceCents: 350,
      quantity: 1,
      source: 'APP',
      note: null,
    });
    req.flush({
      id: 77,
      targetUserId: 1,
      targetDisplayName: 'Fabi',
      actorUserId: 1,
      actorDisplayName: 'Fabi',
      drinkId: null,
      label: 'Chips',
      quantity: 1,
      unitPriceCents: 350,
      totalCents: 350,
      source: 'APP',
      note: null,
      invoiceId: null,
      createdAt: new Date().toISOString(),
    });
    http.expectOne((r) => r.url === '/api/activity').flush(ACTIVITY);
    http
      .expectOne('/api/balances/member/1')
      .flush(makeStand(1, 'Fabi', { openEntriesCents: 850, totalDueCents: 850 }));
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="drinks-open-stand"]')?.textContent).toContain('8,50 €');
  });

  it('switches cleanly between Favoriten and specific category tabs', () => {
    const el = fixture.nativeElement as HTMLElement;
    const bierChip = Array.from(el.querySelectorAll<HTMLButtonElement>('[role="tab"]')).find(
      (b) => b.textContent?.trim() === 'Bier',
    );
    bierChip?.click();
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="drink-plus-100"]')).toBeTruthy();
    expect(el.querySelector('[data-testid="drink-plus-102"]')).toBeTruthy();
    expect(el.querySelector('[data-testid="drink-plus-101"]')).toBeNull();
    expect(el.querySelector('[data-testid="drink-plus-106"]')).toBeNull();

    const favChip = Array.from(el.querySelectorAll<HTMLButtonElement>('[role="tab"]')).find(
      (b) => b.textContent?.trim() === 'Favoriten',
    );
    favChip?.click();
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="drink-plus-106"]')).toBeTruthy();
    expect(el.querySelector('[data-testid="drink-plus-101"]')).toBeTruthy();
  });

  it('paginates Person wählen picker at 8 per page and resets page on search and reopen', () => {
    const el = fixture.nativeElement as HTMLElement;

    el.querySelector<HTMLButtonElement>('[data-testid="open-person-picker"]')?.click();
    fixture.detectChanges();

    const picker = el.querySelector<HTMLElement>('[data-testid="person-picker-dialog"]');
    expect(picker).toBeTruthy();
    expect(picker?.querySelectorAll('[data-testid^="person-picker-option-"]').length).toBe(8);
    expect(picker?.querySelector('[data-testid="pagination-status"]')?.textContent?.trim()).toBe(
      '1–8 von 22 Personen',
    );

    // Navigate to page 2 -> 8 items (9–16)
    picker?.querySelector<HTMLButtonElement>('[data-testid="pagination-next"]')?.click();
    fixture.detectChanges();
    expect(picker?.querySelectorAll('[data-testid^="person-picker-option-"]').length).toBe(8);
    expect(picker?.querySelector('[data-testid="pagination-status"]')?.textContent?.trim()).toBe(
      '9–16 von 22 Personen',
    );

    // Navigate to page 3 -> remaining 6 items (17–22)
    picker?.querySelector<HTMLButtonElement>('[data-testid="pagination-page-3"]')?.click();
    fixture.detectChanges();
    expect(picker?.querySelectorAll('[data-testid^="person-picker-option-"]').length).toBe(6);
    expect(picker?.querySelector('[data-testid="pagination-status"]')?.textContent?.trim()).toBe(
      '17–22 von 22 Personen',
    );

    // Searching resets page back to 1
    const searchInput = picker?.querySelector<HTMLInputElement>(
      '[data-testid="person-picker-search"]',
    );
    expect(searchInput).toBeTruthy();
    if (searchInput) {
      searchInput.value = 'Gast';
      searchInput.dispatchEvent(new Event('input'));
    }
    fixture.detectChanges();
    expect(picker?.querySelectorAll('[data-testid^="person-picker-option-"]').length).toBe(8);
    expect(picker?.querySelector('[data-testid="pagination-status"]')?.textContent?.trim()).toBe(
      '1–8 von 20 Personen',
    );

    // Advance to page 2, close dialog, reopen -> resets both search and page to 1
    picker?.querySelector<HTMLButtonElement>('[data-testid="pagination-next"]')?.click();
    fixture.detectChanges();
    expect(picker?.querySelector('[data-testid="pagination-status"]')?.textContent?.trim()).toBe(
      '9–16 von 20 Personen',
    );

    el.querySelector<HTMLButtonElement>('[aria-label="Schließen"]')?.click();
    fixture.detectChanges();
    el.querySelector<HTMLButtonElement>('[data-testid="open-person-picker"]')?.click();
    fixture.detectChanges();

    const reopenedPicker = el.querySelector<HTMLElement>('[data-testid="person-picker-dialog"]');
    expect(
      reopenedPicker?.querySelector('[data-testid="pagination-status"]')?.textContent?.trim(),
    ).toBe('1–8 von 22 Personen');
    expect(reopenedPicker?.querySelectorAll('[data-testid^="person-picker-option-"]').length).toBe(
      8,
    );
  });

  it('paginates Letzte Buchungen at 5 per page and keeps Mein Stand dialog free of inner scroll wrappers', () => {
    const manyActivities: ActivityLogDto[] = Array.from({ length: 12 }, (_, idx) => ({
      id: idx + 1,
      category: 'DRINK',
      action: 'entry_created',
      actorUserId: 1,
      actorDisplayName: 'Fabi',
      targetUserId: 1,
      targetDisplayName: 'Fabi',
      summary: `+1× Buchung ${idx + 1}`,
      metadataJson: null,
      source: idx % 2 === 0 ? 'APP' : 'KIOSK',
      createdAt: new Date().toISOString(),
    }));

    // Trigger refresh of activity list via booking +1 Helles
    const el = fixture.nativeElement as HTMLElement;
    el.querySelector<HTMLButtonElement>('[data-testid="drink-plus-100"]')?.click();
    http.expectOne('/api/entries').flush({
      id: 99,
      targetUserId: 1,
      targetDisplayName: 'Fabi',
      actorUserId: 1,
      actorDisplayName: 'Fabi',
      drinkId: 100,
      label: 'Helles',
      quantity: 1,
      unitPriceCents: 250,
      totalCents: 250,
      source: 'APP',
      note: null,
      invoiceId: null,
      createdAt: new Date().toISOString(),
    });
    http.expectOne((r) => r.url === '/api/activity').flush(manyActivities);
    http.expectOne('/api/balances/member/1').flush(makeStand(1, 'Fabi'));
    fixture.detectChanges();

    const activityPagination = el.querySelector<HTMLElement>(
      '[data-testid="drinks-activity-pagination"]',
    );
    expect(activityPagination).toBeTruthy();
    expect(el.querySelectorAll('[data-testid="drinks-activity-item"]').length).toBe(5);
    expect(
      activityPagination?.querySelector('[data-testid="pagination-status"]')?.textContent?.trim(),
    ).toBe('1–5 von 12 Buchungen');

    activityPagination
      ?.querySelector<HTMLButtonElement>('[data-testid="pagination-next"]')
      ?.click();
    fixture.detectChanges();
    expect(el.querySelectorAll('[data-testid="drinks-activity-item"]').length).toBe(5);
    expect(
      activityPagination?.querySelector('[data-testid="pagination-status"]')?.textContent?.trim(),
    ).toBe('6–10 von 12 Buchungen');
    expect(el.textContent).toContain('+1× Buchung 6');

    activityPagination
      ?.querySelector<HTMLButtonElement>('[data-testid="pagination-page-3"]')
      ?.click();
    fixture.detectChanges();
    expect(el.querySelectorAll('[data-testid="drinks-activity-item"]').length).toBe(2);
    expect(
      activityPagination?.querySelector('[data-testid="pagination-status"]')?.textContent?.trim(),
    ).toBe('11–12 von 12 Buchungen');

    // Open Mein Stand dialog and verify no redundant inner scroll wrapper clips bottom padding
    el.querySelector<HTMLButtonElement>('[data-testid="drinks-open-stand"]')?.click();
    fixture.detectChanges();
    http.expectOne('/api/balances/member/1').flush(makeStand(1, 'Fabi'));
    fixture.detectChanges();

    const standDialog = el.querySelector<HTMLElement>('[data-testid="drinks-stand-dialog"]');
    expect(standDialog).toBeTruthy();
    expect(standDialog?.className).not.toContain('overflow-y-auto');
    expect(standDialog?.className).not.toContain('max-h-');
  });
});
