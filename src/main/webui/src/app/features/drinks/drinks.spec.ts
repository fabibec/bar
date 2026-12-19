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
  ],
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
    groupedOpenDrinks: [{ label: 'Helles', quantity: 2, unitPriceCents: 250, totalCents: 500 }],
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

  it('renders crisp Lucide icons without raw Material slug text and shows live stand pill', () => {
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Helles');
    expect(el.textContent).toContain('2,50 €');
    expect(el.textContent).toContain('🥤');
    expect(el.textContent).not.toContain('sports_bar');

    const pickerTrigger = el.querySelector<HTMLButtonElement>('[data-testid="open-person-picker"]');
    expect(pickerTrigger?.textContent).toContain('22');

    const standPill = el.querySelector<HTMLButtonElement>('[data-testid="drinks-open-stand"]');
    expect(standPill?.textContent).toContain('5,00 €');
  });

  it('filters 22 members inside searchable picker dialog, selects friend, and refreshes stand on +1/-1/Undo', () => {
    const el = fixture.nativeElement as HTMLElement;

    // Open searchable member picker
    el.querySelector<HTMLButtonElement>('[data-testid="open-person-picker"]')?.click();
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="person-picker-dialog"]')).toBeTruthy();
    const initialCards = el.querySelectorAll('[data-testid^="person-picker-option-"]');
    expect(initialCards.length).toBe(22);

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

    http.expectOne('/api/balances/member/2').flush(
      makeStand(2, 'Max Mustermann', {
        openEntriesCents: 250,
        openEntriesCount: 1,
        openInvoicesCents: 1000,
        openInvoicesCount: 1,
        totalDueCents: 1250,
        groupedOpenDrinks: [{ label: 'Helles', quantity: 1, unitPriceCents: 250, totalCents: 250 }],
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
      }),
    );
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="person-picker-dialog"]')).toBeNull();
    expect(el.textContent).toContain('Buchen für Max Mustermann');
    expect(el.querySelector('[data-testid="drinks-open-stand"]')?.textContent).toContain('12,50 €');

    // Open stand dialog -> refreshes live stand and inspect grouped drinks + open invoice
    el.querySelector<HTMLButtonElement>('[data-testid="drinks-open-stand"]')?.click();
    fixture.detectChanges();
    http.expectOne('/api/balances/member/2').flush(
      makeStand(2, 'Max Mustermann', {
        openEntriesCents: 250,
        openEntriesCount: 1,
        openInvoicesCents: 1000,
        openInvoicesCount: 1,
        totalDueCents: 1250,
        groupedOpenDrinks: [{ label: 'Helles', quantity: 1, unitPriceCents: 250, totalCents: 250 }],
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
      }),
    );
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

    // Book +1 Helles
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
      }),
    );
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="drinks-open-stand"]')?.textContent).toContain('15,00 €');
    expect(toast.toasts()[0].message).toBe('+1× Helles für Max Mustermann');
    expect(toast.toasts()[0].action?.label).toBe('Rückgängig');

    // Trigger Undo -> refreshes stand
    toast.triggerAction(toast.toasts()[0].id);
    const delReq = http.expectOne('/api/entries/55');
    expect(delReq.request.method).toBe('DELETE');
    delReq.flush(null);
    http.expectOne((r) => r.url === '/api/activity').flush(ACTIVITY);
    http.expectOne('/api/balances/member/2').flush(
      makeStand(2, 'Max Mustermann', {
        openEntriesCents: 250,
        openEntriesCount: 1,
        totalDueCents: 1250,
      }),
    );
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="drinks-open-stand"]')?.textContent).toContain('12,50 €');

    // Book -1 Helles -> refreshes stand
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
      }),
    );
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="drinks-open-stand"]')?.textContent).toContain('10,00 €');
  });

  it('rejects invalid custom euro strings and submits valid custom entry with stand refresh', () => {
    const el = fixture.nativeElement as HTMLElement;
    el.querySelector<HTMLButtonElement>('[data-testid="open-custom-entry"]')?.click();
    fixture.detectChanges();

    const labelInput = el.querySelector<HTMLInputElement>('[data-testid="custom-label"]');
    const priceInput = el.querySelector<HTMLInputElement>('[data-testid="custom-price"]');
    const submitBtn = el.querySelector<HTMLButtonElement>('[data-testid="custom-submit"]');
    expect(labelInput && priceInput && submitBtn).toBeTruthy();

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

    if (priceInput) {
      priceInput.value = '3,50';
      priceInput.dispatchEvent(new Event('input'));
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

  it('filters drinks by selected category', () => {
    const el = fixture.nativeElement as HTMLElement;
    const bierChip = Array.from(el.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Bier',
    );
    bierChip?.click();
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="drink-plus-100"]')).toBeTruthy();
    expect(el.querySelector('[data-testid="drink-plus-101"]')).toBeNull();
  });
});
