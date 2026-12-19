import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DirectoryUserDto, UserDto } from '../../core/api.models';
import { AuthService } from '../../core/auth.service';
import type { ActivityLogDto, CatalogResponseDto, DrinkEntryDto } from '../../core/drinks.service';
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
  { id: 2, displayName: 'Max', avatarColor: '#34c759' },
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
      icon: '🍺',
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
    targetDisplayName: 'Max',
    summary: '+1× Helles',
    metadataJson: null,
    source: 'KIOSK',
    createdAt: new Date().toISOString(),
  },
];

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
    fixture.detectChanges();
  });

  afterEach(() => {
    toast.clear();
    http.verify();
    vi.useRealTimers();
  });

  it('defaults to current user, switches to friend, and books +1 and -1 with Undo toast', () => {
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Helles');
    expect(el.textContent).toContain('2,50 €');

    // Select friend Max
    const friendBtn = Array.from(el.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Max'),
    );
    expect(friendBtn).toBeTruthy();
    friendBtn?.click();
    fixture.detectChanges();

    expect(el.textContent).toContain('Buchen für Max');

    // Book +1 Helles
    const plusBtn = el.querySelector<HTMLButtonElement>('[data-testid="drink-plus-100"]');
    expect(plusBtn).toBeTruthy();
    plusBtn?.click();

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
      targetDisplayName: 'Max',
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
    fixture.detectChanges();

    expect(toast.toasts().length).toBe(1);
    expect(toast.toasts()[0].message).toBe('+1× Helles für Max');
    expect(toast.toasts()[0].action?.label).toBe('Rückgängig');

    // Trigger Undo
    toast.triggerAction(toast.toasts()[0].id);
    const delReq = http.expectOne('/api/entries/55');
    expect(delReq.request.method).toBe('DELETE');
    delReq.flush(null);
    http.expectOne((r) => r.url === '/api/activity').flush(ACTIVITY);

    // Book -1 Helles
    const minusBtn = el.querySelector<HTMLButtonElement>('[data-testid="drink-minus-100"]');
    expect(minusBtn).toBeTruthy();
    minusBtn?.click();

    const minusReq = http.expectOne('/api/entries');
    expect(minusReq.request.body).toEqual({
      targetUserId: 2,
      drinkId: 100,
      quantity: -1,
      source: 'APP',
    });
    minusReq.flush({ ...entry, id: 56, quantity: -1, totalCents: -250 });
    http.expectOne((r) => r.url === '/api/activity').flush(ACTIVITY);
  });

  it('rejects invalid custom euro strings and submits valid custom entry', () => {
    const el = fixture.nativeElement as HTMLElement;
    const openBtn = el.querySelector<HTMLButtonElement>('[data-testid="open-custom-entry"]');
    openBtn?.click();
    fixture.detectChanges();

    const labelInput = el.querySelector<HTMLInputElement>('[data-testid="custom-label"]');
    const priceInput = el.querySelector<HTMLInputElement>('[data-testid="custom-price"]');
    const submitBtn = el.querySelector<HTMLButtonElement>('[data-testid="custom-submit"]');
    expect(labelInput && priceInput && submitBtn).toBeTruthy();

    // Invalid amount: negative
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

    // Valid amount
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
