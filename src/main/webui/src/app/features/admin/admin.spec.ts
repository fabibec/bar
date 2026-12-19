import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { DeviceSnapshotDto, UserDto } from '../../core/api.models';
import type { ActivityLogDto, BarSettingsDto, CatalogResponse } from '../../core/billing.service';
import { AdminComponent } from './admin';

const USERS: UserDto[] = [
  {
    id: 1,
    username: 'admin',
    displayName: 'Admin',
    email: 'admin@example.test',
    avatarColor: '#007aff',
    active: true,
    roles: ['admin', 'member'],
    createdAt: '2026-01-01T00:00:00Z',
  },
  {
    id: 3,
    username: 'newbie',
    displayName: 'New Guest',
    email: 'guest@example.test',
    avatarColor: '#ff9500',
    active: true,
    roles: ['pending'],
    createdAt: '2026-04-10T00:00:00Z',
  },
];

const CATALOG: CatalogResponse = {
  categories: [{ id: 1, name: 'Bier', color: '#007AFF', sortOrder: 0 }],
  drinks: [
    {
      id: 1,
      categoryId: 1,
      name: 'Pils',
      priceCents: 250,
      icon: 'beer',
      active: true,
      sortOrder: 0,
    },
  ],
};

const SETTINGS: BarSettingsDto = {
  barName: 'Kellerbar',
  paypalMeTemplate: 'https://paypal.me/kellerbar',
  iban: 'DE89370400440532013000',
  accountHolder: 'Kellerbar e.V.',
  invoiceDueDays: 14,
  emailFromName: 'Kellerbar',
  emailIntro: 'Hallo!',
  kioskPinConfigured: true,
};

const HEATING: DeviceSnapshotDto = {
  type: 'snapshot',
  relayOnline: true,
  relayOn: false,
  lastError: null,
  temperature: 20.5,
  humidity: 50,
  battery: 90,
  trend: 'stable',
  autoEnabled: false,
  targetTemperature: 21,
  hysteresisC: 0.5,
  timerRemainingSeconds: 0,
  timerActive: false,
  shutdownTime: '02:00',
  updatedAt: '2026-04-16T18:00:00Z',
};

const ACTIVITY: ActivityLogDto[] = [
  {
    id: 1,
    category: 'DRINK',
    action: 'ENTRY_CREATED',
    actorUserId: 1,
    actorDisplayName: 'Admin',
    targetUserId: 1,
    targetDisplayName: 'Admin',
    summary: 'Pils gebucht',
    metadataJson: null,
    source: 'APP',
    createdAt: '2026-04-16T18:00:00Z',
  },
];

async function settle(fixture: {
  whenStable(): Promise<unknown>;
  detectChanges(): void;
}): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await fixture.whenStable();
  fixture.detectChanges();
}

async function flushInitial(
  httpMock: HttpTestingController,
  fixture: { whenStable(): Promise<unknown>; detectChanges(): void },
): Promise<void> {
  httpMock.expectOne('/api/users').flush(USERS);
  httpMock.expectOne('/api/catalog?includeInactive=true').flush(CATALOG);
  httpMock.expectOne('/api/settings').flush(SETTINGS);
  httpMock.expectOne('/api/heating').flush(HEATING);
  httpMock.expectOne('/api/activity?limit=100').flush(ACTIVITY);
  await settle(fixture);
}

describe('AdminComponent', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AdminComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();

    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('approves a pending user as member', async () => {
    const fixture = TestBed.createComponent(AdminComponent);
    fixture.detectChanges();
    await flushInitial(httpMock, fixture);

    const approveBtn = fixture.nativeElement.querySelector(
      '[data-testid="approve-user-3"]',
    ) as HTMLButtonElement;
    approveBtn.click();
    fixture.detectChanges();

    const req = httpMock.expectOne('/api/users/3/approve');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({});
    req.flush({ ...USERS[1], roles: ['member'] });
    await settle(fixture);
  });

  it('toggles a role on an active member', async () => {
    const fixture = TestBed.createComponent(AdminComponent);
    fixture.detectChanges();
    await flushInitial(httpMock, fixture);

    const roleBtn = fixture.nativeElement.querySelector(
      '[data-testid="role-toggle-1-treasurer"]',
    ) as HTMLButtonElement;
    roleBtn.click();
    fixture.detectChanges();

    const req = httpMock.expectOne('/api/users/1/roles');
    expect(req.request.method).toBe('PUT');
    expect(req.request.body).toEqual({ roles: ['admin', 'member', 'treasurer'] });
    req.flush({ ...USERS[0], roles: ['admin', 'member', 'treasurer'] });
    await settle(fixture);
  });

  it('converts Euro input to integer cents when creating a drink', async () => {
    const fixture = TestBed.createComponent(AdminComponent);
    fixture.detectChanges();
    await flushInitial(httpMock, fixture);

    const tabButtons = Array.from(
      fixture.nativeElement.querySelectorAll('[role="tab"]'),
    ) as HTMLButtonElement[];
    tabButtons[1].click();
    fixture.detectChanges();

    const nameInput = fixture.nativeElement.querySelector(
      '[data-testid="drink-name-input"]',
    ) as HTMLInputElement;
    const priceInput = fixture.nativeElement.querySelector(
      '[data-testid="drink-price-input"]',
    ) as HTMLInputElement;
    nameInput.value = 'Spezi';
    nameInput.dispatchEvent(new Event('input'));
    priceInput.value = '2,40';
    priceInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    const saveBtn = fixture.nativeElement.querySelector(
      '[data-testid="drink-save-btn"]',
    ) as HTMLButtonElement;
    saveBtn.click();
    fixture.detectChanges();

    const req = httpMock.expectOne('/api/catalog/drinks');
    expect(req.request.method).toBe('POST');
    expect(req.request.body.name).toBe('Spezi');
    expect(req.request.body.priceCents).toBe(240);
    req.flush({
      id: 2,
      categoryId: 1,
      name: 'Spezi',
      priceCents: 240,
      icon: null,
      active: true,
      sortOrder: 0,
    });
    await settle(fixture);
  });

  it('validates Kiosk PIN must be 4-8 digits before submitting settings', async () => {
    const fixture = TestBed.createComponent(AdminComponent);
    fixture.detectChanges();
    await flushInitial(httpMock, fixture);

    const tabButtons = Array.from(
      fixture.nativeElement.querySelectorAll('[role="tab"]'),
    ) as HTMLButtonElement[];
    tabButtons[2].click();
    fixture.detectChanges();

    const pinInput = fixture.nativeElement.querySelector(
      '[data-testid="settings-pin-input"]',
    ) as HTMLInputElement;
    pinInput.value = '12ab';
    pinInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    const saveBtn = fixture.nativeElement.querySelector(
      '[data-testid="settings-save-btn"]',
    ) as HTMLButtonElement;
    saveBtn.click();
    fixture.detectChanges();

    httpMock.expectNone('/api/settings');
    expect(fixture.nativeElement.textContent).toContain('4–8 Ziffern');
  });

  it('filters members by displayName, username, or email and clears search', async () => {
    const fixture = TestBed.createComponent(AdminComponent);
    fixture.detectChanges();

    const users: UserDto[] = [
      USERS[0],
      {
        id: 2,
        username: 'mmeier',
        displayName: 'Max Meier',
        email: 'max@example.test',
        avatarColor: '#34c759',
        active: true,
        roles: ['member'],
        createdAt: '2026-01-02T00:00:00Z',
      },
    ];
    httpMock.expectOne('/api/users').flush(users);
    httpMock.expectOne('/api/catalog?includeInactive=true').flush(CATALOG);
    httpMock.expectOne('/api/settings').flush(SETTINGS);
    httpMock.expectOne('/api/heating').flush(HEATING);
    httpMock.expectOne('/api/activity?limit=100').flush(ACTIVITY);
    await settle(fixture);

    const el: HTMLElement = fixture.nativeElement;
    const searchInput = el.querySelector('[data-testid="member-search-input"]') as HTMLInputElement;
    expect(searchInput).not.toBeNull();

    searchInput.value = 'mmeier';
    searchInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(el.textContent).toContain('Max Meier');
    expect(el.textContent).not.toContain('admin@example.test');

    searchInput.value = 'admin@example.test';
    searchInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(el.textContent).toContain('admin@example.test');
    expect(el.textContent).not.toContain('Max Meier');

    const clearBtn = el.querySelector('[data-testid="member-search-clear"]') as HTMLButtonElement;
    clearBtn.click();
    fixture.detectChanges();
    expect(el.textContent).toContain('Max Meier');
    expect(el.textContent).toContain('admin@example.test');
  });

  it('selects category color via swatch radiogroup and submits hex color without raw color input', async () => {
    const fixture = TestBed.createComponent(AdminComponent);
    fixture.detectChanges();
    await flushInitial(httpMock, fixture);

    const tabButtons = Array.from(
      fixture.nativeElement.querySelectorAll('[role="tab"]'),
    ) as HTMLButtonElement[];
    tabButtons[1].click();
    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('input[type="color"]')).toBeNull();
    expect(el.querySelector('[role="radiogroup"][aria-label="Kategoriefarbe"]')).not.toBeNull();

    const orangeSwatch = el.querySelector(
      '[data-testid="category-color-#FF9500"]',
    ) as HTMLButtonElement | null;
    expect(orangeSwatch).not.toBeNull();
    orangeSwatch?.click();
    fixture.detectChanges();
    expect(orangeSwatch?.getAttribute('aria-checked')).toBe('true');

    const catNameInput = el.querySelector(
      '[data-testid="category-name-input"]',
    ) as HTMLInputElement;
    catNameInput.value = 'Softdrinks';
    catNameInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    const saveCatBtn = el.querySelector('[data-testid="category-save-btn"]') as HTMLButtonElement;
    saveCatBtn.click();
    fixture.detectChanges();

    const req = httpMock.expectOne('/api/catalog/categories');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ name: 'Softdrinks', color: '#FF9500', sortOrder: 1 });
    req.flush({ id: 2, name: 'Softdrinks', color: '#FF9500', sortOrder: 1 });
    await settle(fixture);
  });

  it('removes drink icons completely and sends icon: null when creating a drink', async () => {
    const fixture = TestBed.createComponent(AdminComponent);
    fixture.detectChanges();

    const slugCatalog: CatalogResponse = {
      categories: CATALOG.categories,
      drinks: [
        {
          id: 1,
          categoryId: 1,
          name: 'Helles',
          priceCents: 250,
          icon: 'sports_bar',
          active: true,
          sortOrder: 0,
        },
      ],
    };
    httpMock.expectOne('/api/users').flush(USERS);
    httpMock.expectOne('/api/catalog?includeInactive=true').flush(slugCatalog);
    httpMock.expectOne('/api/settings').flush(SETTINGS);
    httpMock.expectOne('/api/heating').flush(HEATING);
    httpMock.expectOne('/api/activity?limit=100').flush(ACTIVITY);
    await settle(fixture);

    const tabButtons = Array.from(
      fixture.nativeElement.querySelectorAll('[role="tab"]'),
    ) as HTMLButtonElement[];
    tabButtons[1].click();
    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('z-drink-icon')).toBeNull();
    expect(el.querySelector('[data-testid^="drink-icon-option-"]')).toBeNull();
    expect(el.textContent).not.toContain('sports_bar');
    expect(el.querySelector('[data-testid="drink-category-dot-1"]')).not.toBeNull();

    const nameInput = el.querySelector('[data-testid="drink-name-input"]') as HTMLInputElement;
    const priceInput = el.querySelector('[data-testid="drink-price-input"]') as HTMLInputElement;
    nameInput.value = 'Spritz';
    nameInput.dispatchEvent(new Event('input'));
    priceInput.value = '4,00';
    priceInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    const saveBtn = el.querySelector('[data-testid="drink-save-btn"]') as HTMLButtonElement;
    saveBtn.click();
    fixture.detectChanges();

    const req = httpMock.expectOne('/api/catalog/drinks');
    expect(req.request.body.icon).toBeNull();
    req.flush({
      id: 2,
      categoryId: 1,
      name: 'Spritz',
      priceCents: 400,
      icon: null,
      active: true,
      sortOrder: 1,
    });
    await settle(fixture);
  });

  it('renders audit filter pills with scrollbar-none and block labels in settings', async () => {
    const fixture = TestBed.createComponent(AdminComponent);
    fixture.detectChanges();
    await flushInitial(httpMock, fixture);

    const el: HTMLElement = fixture.nativeElement;
    const tabButtons = Array.from(el.querySelectorAll('[role="tab"]')) as HTMLButtonElement[];

    tabButtons[2].click();
    fixture.detectChanges();
    const labels = Array.from(el.querySelectorAll('label'));
    expect(labels.length).toBeGreaterThan(0);
    for (const label of labels) {
      expect(label.className).toContain('block');
    }

    tabButtons[3].click();
    fixture.detectChanges();
    const filterStrip = el.querySelector(
      '[data-testid="audit-filter-strip"]',
    ) as HTMLElement | null;
    expect(filterStrip).not.toBeNull();
    expect(filterStrip?.className).toContain('scrollbar-none');
  });

  it('uses min-h-[36px] touch targets for approval and role toggle buttons', async () => {
    const fixture = TestBed.createComponent(AdminComponent);
    fixture.detectChanges();
    await flushInitial(httpMock, fixture);

    const el: HTMLElement = fixture.nativeElement;
    const roleBtn = el.querySelector(
      '[data-testid="role-toggle-1-treasurer"]',
    ) as HTMLButtonElement;
    expect(roleBtn.className).toContain('min-h-[36px]');

    const approvalButtons = Array.from(el.querySelectorAll('button')).filter((btn) =>
      btn.textContent?.trim().startsWith('+ '),
    );
    expect(approvalButtons.length).toBeGreaterThan(0);
    for (const btn of approvalButtons) {
      expect(btn.className).toContain('min-h-[36px]');
    }
  });

  it('uses accent-foreground on active role toggles and audit filter pills instead of text-white', async () => {
    const fixture = TestBed.createComponent(AdminComponent);
    fixture.detectChanges();
    await flushInitial(httpMock, fixture);

    const el: HTMLElement = fixture.nativeElement;
    const activeRoleBtn = el.querySelector(
      '[data-testid="role-toggle-1-admin"]',
    ) as HTMLButtonElement;
    expect(activeRoleBtn.className).toContain('bg-[var(--accent)]');
    expect(activeRoleBtn.className).toContain('text-[var(--accent-foreground)]');
    expect(activeRoleBtn.className).not.toContain('text-white');

    const tabButtons = Array.from(el.querySelectorAll('[role="tab"]')) as HTMLButtonElement[];
    tabButtons[3].click();
    fixture.detectChanges();

    const filterStrip = el.querySelector('[data-testid="audit-filter-strip"]') as HTMLElement;
    const allPill = filterStrip.querySelector('button') as HTMLButtonElement;
    expect(allPill.className).toContain('bg-[var(--accent)]');
    expect(allPill.className).toContain('text-[var(--accent-foreground)]');
    expect(allPill.className).not.toContain('text-white');
  });

  it('paginates active members at 10 per page and resets to page 1 on search', async () => {
    const fixture = TestBed.createComponent(AdminComponent);
    fixture.detectChanges();

    const manyUsers: UserDto[] = Array.from({ length: 12 }, (_, idx) => ({
      id: idx + 1,
      username: `member${idx + 1}`,
      displayName: `Mitglied ${String(idx + 1).padStart(2, '0')}`,
      email: `m${idx + 1}@example.test`,
      avatarColor: '#007aff',
      active: true,
      roles: ['member'],
      createdAt: '2026-01-01T00:00:00Z',
    }));

    httpMock.expectOne('/api/users').flush(manyUsers);
    httpMock.expectOne('/api/catalog?includeInactive=true').flush(CATALOG);
    httpMock.expectOne('/api/settings').flush(SETTINGS);
    httpMock.expectOne('/api/heating').flush(HEATING);
    httpMock.expectOne('/api/activity?limit=100').flush(ACTIVITY);
    await settle(fixture);

    const el: HTMLElement = fixture.nativeElement;
    const pagination = el.querySelector('[data-testid="users-pagination"]') as HTMLElement | null;
    expect(pagination).not.toBeNull();
    expect(pagination?.textContent).toContain('1–10 von 12');
    expect(el.textContent).toContain('Mitglied 01');
    expect(el.textContent).not.toContain('Mitglied 11');

    const page2Btn = pagination?.querySelector(
      '[data-testid="pagination-page-2"]',
    ) as HTMLButtonElement;
    page2Btn.click();
    fixture.detectChanges();

    expect(pagination?.textContent).toContain('11–12 von 12');
    expect(el.textContent).toContain('Mitglied 11');
    expect(el.textContent).toContain('Mitglied 12');
    expect(el.textContent).not.toContain('Mitglied 01');

    // Searching must reset back to page 1
    const searchInput = el.querySelector('[data-testid="member-search-input"]') as HTMLInputElement;
    searchInput.value = 'Mitglied 01';
    searchInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    expect(el.textContent).toContain('Mitglied 01');
    expect(el.textContent).not.toContain('Mitglied 11');
  });

  it('paginates drinks at 10 per page', async () => {
    const fixture = TestBed.createComponent(AdminComponent);
    fixture.detectChanges();

    const manyDrinks: CatalogResponse = {
      categories: CATALOG.categories,
      drinks: Array.from({ length: 12 }, (_, idx) => ({
        id: idx + 1,
        categoryId: 1,
        name: `Getränk ${String(idx + 1).padStart(2, '0')}`,
        priceCents: 200 + idx * 10,
        icon: null,
        active: true,
        sortOrder: idx,
      })),
    };

    httpMock.expectOne('/api/users').flush(USERS);
    httpMock.expectOne('/api/catalog?includeInactive=true').flush(manyDrinks);
    httpMock.expectOne('/api/settings').flush(SETTINGS);
    httpMock.expectOne('/api/heating').flush(HEATING);
    httpMock.expectOne('/api/activity?limit=100').flush(ACTIVITY);
    await settle(fixture);

    const el: HTMLElement = fixture.nativeElement;
    const tabButtons = Array.from(el.querySelectorAll('[role="tab"]')) as HTMLButtonElement[];
    tabButtons[1].click();
    fixture.detectChanges();

    const pagination = el.querySelector('[data-testid="drinks-pagination"]') as HTMLElement | null;
    expect(pagination).not.toBeNull();
    expect(pagination?.textContent).toContain('1–10 von 12');
    expect(el.textContent).toContain('Getränk 01');
    expect(el.textContent).not.toContain('Getränk 11');

    const nextBtn = pagination?.querySelector(
      '[data-testid="pagination-next"]',
    ) as HTMLButtonElement;
    nextBtn.click();
    fixture.detectChanges();

    expect(pagination?.textContent).toContain('11–12 von 12');
    expect(el.textContent).toContain('Getränk 11');
    expect(el.textContent).not.toContain('Getränk 01');
  });

  it('paginates activity log at 12 per page and resets to page 1 on category filter change', async () => {
    const fixture = TestBed.createComponent(AdminComponent);
    fixture.detectChanges();

    const manyActivity: ActivityLogDto[] = Array.from({ length: 15 }, (_, idx) => ({
      id: idx + 1,
      category: idx % 2 === 0 ? 'DRINK' : 'PAYMENT',
      action: 'ENTRY_CREATED',
      actorUserId: 1,
      actorDisplayName: 'Admin',
      targetUserId: 1,
      targetDisplayName: 'Admin',
      summary: `Ereignis ${String(idx + 1).padStart(2, '0')}`,
      metadataJson: null,
      source: 'APP',
      createdAt: `2026-04-16T18:${String(idx).padStart(2, '0')}:00Z`,
    }));

    httpMock.expectOne('/api/users').flush(USERS);
    httpMock.expectOne('/api/catalog?includeInactive=true').flush(CATALOG);
    httpMock.expectOne('/api/settings').flush(SETTINGS);
    httpMock.expectOne('/api/heating').flush(HEATING);
    httpMock.expectOne('/api/activity?limit=100').flush(manyActivity);
    await settle(fixture);

    const el: HTMLElement = fixture.nativeElement;
    const tabButtons = Array.from(el.querySelectorAll('[role="tab"]')) as HTMLButtonElement[];
    tabButtons[3].click();
    fixture.detectChanges();

    const pagination = el.querySelector(
      '[data-testid="activity-pagination"]',
    ) as HTMLElement | null;
    expect(pagination).not.toBeNull();
    expect(pagination?.textContent).toContain('1–12 von 15');
    expect(el.textContent).toContain('Ereignis 01');
    expect(el.textContent).not.toContain('Ereignis 13');

    const page2Btn = pagination?.querySelector(
      '[data-testid="pagination-page-2"]',
    ) as HTMLButtonElement;
    page2Btn.click();
    fixture.detectChanges();

    expect(pagination?.textContent).toContain('13–15 von 15');
    expect(el.textContent).toContain('Ereignis 13');
    expect(el.textContent).not.toContain('Ereignis 01');

    // Switching category filter resets to page 1 and fetches limit=100
    const filterButtons = Array.from(
      el.querySelectorAll('[data-testid="audit-filter-strip"] button'),
    ) as HTMLButtonElement[];
    const drinkFilterBtn = filterButtons.find((b) => b.textContent?.trim() === 'Getränke');
    expect(drinkFilterBtn).toBeDefined();
    drinkFilterBtn?.click();
    fixture.detectChanges();

    const filterReq = httpMock.expectOne('/api/activity?limit=100&category=DRINK');
    filterReq.flush(manyActivity.filter((a) => a.category === 'DRINK'));
    await settle(fixture);

    expect(el.textContent).toContain('Ereignis 01');
    expect(el.textContent).not.toContain('Ereignis 14');
  });

  it('keeps drink prices and categories on a single line via whitespace-nowrap', async () => {
    const fixture = TestBed.createComponent(AdminComponent);
    fixture.detectChanges();

    httpMock.expectOne('/api/users').flush(USERS);
    httpMock.expectOne('/api/catalog?includeInactive=true').flush(CATALOG);
    httpMock.expectOne('/api/settings').flush(SETTINGS);
    httpMock.expectOne('/api/heating').flush(HEATING);
    httpMock.expectOne('/api/activity?limit=100').flush([]);
    await settle(fixture);

    const el: HTMLElement = fixture.nativeElement;
    const tabButtons = Array.from(el.querySelectorAll('[role="tab"]')) as HTMLButtonElement[];
    tabButtons[1].click();
    fixture.detectChanges();

    const firstRowCells = Array.from(
      el.querySelectorAll('[data-testid="drinks-table"] tbody tr:first-child td'),
    ) as HTMLElement[];
    expect(firstRowCells.length).toBeGreaterThanOrEqual(3);
    expect(firstRowCells[1].className).toContain('whitespace-nowrap');
    expect(firstRowCells[2].className).toContain('whitespace-nowrap');
  });
});
