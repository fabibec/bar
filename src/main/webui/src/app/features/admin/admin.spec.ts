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

  it('renders z-drink-icon instead of raw icon slugs and uses icon picker in catalog tab', async () => {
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
    expect(el.querySelector('z-drink-icon svg')).not.toBeNull();
    expect(el.textContent).not.toContain('sports_bar');

    const wineOption = el.querySelector(
      '[data-testid="drink-icon-option-wine_bar"]',
    ) as HTMLButtonElement;
    expect(wineOption).not.toBeNull();
    wineOption.click();
    fixture.detectChanges();
    expect(wineOption.getAttribute('aria-pressed')).toBe('true');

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
    expect(req.request.body.icon).toBe('wine_bar');
    req.flush({
      id: 2,
      categoryId: 1,
      name: 'Spritz',
      priceCents: 400,
      icon: 'wine_bar',
      active: true,
      sortOrder: 1,
    });
    await settle(fixture);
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
});
