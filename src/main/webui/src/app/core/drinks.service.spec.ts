import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Beer, Coffee, CupSoda, Flame, GlassWater, Martini, Wine } from 'lucide-angular';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  type CatalogResponseDto,
  type DrinkEntryDto,
  DrinksService,
  formatEur,
  formatShortDate,
  type MemberStandDto,
  parseEurToCents,
  resolveDrinkIcon,
  type VerifyPinResponseDto,
} from './drinks.service';

describe('formatEur', () => {
  it('formats zero, positive, and negative integer cents in German format', () => {
    expect(formatEur(0)).toBe('0,00 €');
    expect(formatEur(5)).toBe('0,05 €');
    expect(formatEur(250)).toBe('2,50 €');
    expect(formatEur(1999)).toBe('19,99 €');
    expect(formatEur(100000)).toBe('1.000,00 €');
    expect(formatEur(-250)).toBe('-2,50 €');
    expect(formatEur(-5)).toBe('-0,05 €');
  });

  it('guards against non-finite values', () => {
    expect(formatEur(Number.NaN)).toBe('0,00 €');
    expect(formatEur(Number.POSITIVE_INFINITY)).toBe('0,00 €');
    expect(formatEur(Number.NEGATIVE_INFINITY)).toBe('0,00 €');
  });
});

describe('parseEurToCents', () => {
  it('parses valid comma and dot decimal strings cleanly without float drift', () => {
    expect(parseEurToCents('2,50')).toBe(250);
    expect(parseEurToCents('2.5')).toBe(250);
    expect(parseEurToCents('2')).toBe(200);
    expect(parseEurToCents('0,01')).toBe(1);
    expect(parseEurToCents('19.99')).toBe(1999);
    expect(parseEurToCents('1000')).toBe(100000);
    expect(parseEurToCents('1000,00')).toBe(100000);
    expect(parseEurToCents('  3,20 €  ')).toBe(320);
  });

  it('rejects negatives, zero, values above 1000 EUR, and malformed text', () => {
    expect(parseEurToCents('')).toBeNull();
    expect(parseEurToCents('   ')).toBeNull();
    expect(parseEurToCents('0')).toBeNull();
    expect(parseEurToCents('0,00')).toBeNull();
    expect(parseEurToCents('-1')).toBeNull();
    expect(parseEurToCents('-2,50')).toBeNull();
    expect(parseEurToCents('1000,01')).toBeNull();
    expect(parseEurToCents('1500')).toBeNull();
    expect(parseEurToCents('2,505')).toBeNull();
    expect(parseEurToCents('2,5.0')).toBeNull();
    expect(parseEurToCents('abc')).toBeNull();
    expect(parseEurToCents('NaN')).toBeNull();
    expect(parseEurToCents('1e2')).toBeNull();
    expect(parseEurToCents('+2,50')).toBeNull();
    expect(parseEurToCents(',50')).toBeNull();
    expect(parseEurToCents('2,')).toBeNull();
  });
});

describe('DrinksService', () => {
  let service: DrinksService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(DrinksService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
  });

  it('requests catalog with includeInactive query param when true', () => {
    let result: CatalogResponseDto | undefined;
    service.getCatalog(true).subscribe((res) => {
      result = res;
    });

    const req = http.expectOne((r) => r.url === '/api/catalog');
    expect(req.request.method).toBe('GET');
    expect(req.request.params.get('includeInactive')).toBe('true');

    const payload: CatalogResponseDto = { categories: [], drinks: [] };
    req.flush(payload);
    expect(result).toEqual(payload);
  });

  it('posts drink entry payload and deletes entry by id', () => {
    let created: DrinkEntryDto | undefined;
    service
      .createEntry({ targetUserId: 7, drinkId: 3, quantity: 1, source: 'APP' })
      .subscribe((res) => {
        created = res;
      });

    const postReq = http.expectOne('/api/entries');
    expect(postReq.request.method).toBe('POST');
    expect(postReq.request.body).toEqual({
      targetUserId: 7,
      drinkId: 3,
      quantity: 1,
      source: 'APP',
    });

    const entry: DrinkEntryDto = {
      id: 42,
      targetUserId: 7,
      targetDisplayName: 'Max',
      actorUserId: 1,
      actorDisplayName: 'Fabi',
      drinkId: 3,
      label: 'Helles',
      quantity: 1,
      unitPriceCents: 250,
      totalCents: 250,
      source: 'APP',
      note: null,
      invoiceId: null,
      createdAt: '2026-12-19T13:00:00Z',
    };
    postReq.flush(entry);
    expect(created).toEqual(entry);

    service.deleteEntry(42).subscribe();
    const delReq = http.expectOne('/api/entries/42');
    expect(delReq.request.method).toBe('DELETE');
    delReq.flush(null);
  });

  it('lists entries and activity with optional query parameters', () => {
    service.listEntries({ userId: 5, onlyOpen: true, limit: 25 }).subscribe();
    const entriesReq = http.expectOne((r) => r.url === '/api/entries');
    expect(entriesReq.request.method).toBe('GET');
    expect(entriesReq.request.params.get('userId')).toBe('5');
    expect(entriesReq.request.params.get('onlyOpen')).toBe('true');
    expect(entriesReq.request.params.get('limit')).toBe('25');
    entriesReq.flush([]);

    service.listActivity({ limit: 10, category: 'DRINK' }).subscribe();
    const actReq = http.expectOne((r) => r.url === '/api/activity');
    expect(actReq.request.method).toBe('GET');
    expect(actReq.request.params.get('limit')).toBe('10');
    expect(actReq.request.params.get('category')).toBe('DRINK');
    actReq.flush([]);
  });

  it('handles catalog CRUD endpoints cleanly', () => {
    service.createCategory({ name: 'Bier', color: '#f59e0b', sortOrder: 1 }).subscribe();
    const cCreate = http.expectOne('/api/catalog/categories');
    expect(cCreate.request.method).toBe('POST');
    cCreate.flush({ id: 1, name: 'Bier', color: '#f59e0b', sortOrder: 1 });

    service.updateCategory(1, { name: 'Craft', color: '#10b981', sortOrder: 2 }).subscribe();
    const cUpdate = http.expectOne('/api/catalog/categories/1');
    expect(cUpdate.request.method).toBe('PUT');
    cUpdate.flush({ id: 1, name: 'Craft', color: '#10b981', sortOrder: 2 });

    service.deleteCategory(1).subscribe();
    const cDel = http.expectOne('/api/catalog/categories/1');
    expect(cDel.request.method).toBe('DELETE');
    cDel.flush(null);

    service
      .createDrink({
        categoryId: 1,
        name: 'Helles',
        priceCents: 250,
        active: true,
        sortOrder: 1,
      })
      .subscribe();
    const dCreate = http.expectOne('/api/catalog/drinks');
    expect(dCreate.request.method).toBe('POST');
    dCreate.flush({
      id: 10,
      categoryId: 1,
      name: 'Helles',
      priceCents: 250,
      icon: null,
      active: true,
      sortOrder: 1,
    });

    service
      .updateDrink(10, {
        categoryId: 1,
        name: 'Pils',
        priceCents: 280,
        active: true,
        sortOrder: 1,
      })
      .subscribe();
    const dUpdate = http.expectOne('/api/catalog/drinks/10');
    expect(dUpdate.request.method).toBe('PUT');
    dUpdate.flush({
      id: 10,
      categoryId: 1,
      name: 'Pils',
      priceCents: 280,
      icon: null,
      active: true,
      sortOrder: 1,
    });

    service.deleteDrink(10).subscribe();
    const dDel = http.expectOne('/api/catalog/drinks/10');
    expect(dDel.request.method).toBe('DELETE');
    dDel.flush({ deleted: true, deactivated: false, drink: null });
  });

  it('posts kiosk PIN verification request', () => {
    let response: VerifyPinResponseDto | undefined;
    service.verifyKioskPin('1234').subscribe((res) => {
      response = res;
    });

    const req = http.expectOne('/api/kiosk/verify-pin');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({ pin: '1234' });
    req.flush({ valid: true, pinConfigured: true });
    expect(response).toEqual({ valid: true, pinConfigured: true });
  });

  it('fetches live member stand from /api/balances/member/{userId}', () => {
    let stand: MemberStandDto | undefined;
    service.getMemberStand(42).subscribe((res) => {
      stand = res;
    });

    const req = http.expectOne('/api/balances/member/42');
    expect(req.request.method).toBe('GET');

    const payload: MemberStandDto = {
      userId: 42,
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
          id: 99,
          label: 'Helles',
          quantity: 1,
          totalCents: 200,
          createdAt: '2026-12-19T14:00:00Z',
          source: 'KIOSK',
        },
      ],
      openInvoices: [
        {
          id: 7,
          invoiceNumber: 'RE-2026-007',
          dueDate: '2026-12-31',
          totalCents: 1500,
          paidCents: 300,
          remainingCents: 1200,
        },
      ],
    };
    req.flush(payload);
    expect(stand).toEqual(payload);
  });
});

describe('resolveDrinkIcon', () => {
  it('maps Material and alias slugs to crisp Lucide icons', () => {
    expect(resolveDrinkIcon('sports_bar')).toEqual({ lucideIcon: Beer, emoji: null });
    expect(resolveDrinkIcon('beer')).toEqual({ lucideIcon: Beer, emoji: null });
    expect(resolveDrinkIcon('SPORTS_BAR')).toEqual({ lucideIcon: Beer, emoji: null });
    expect(resolveDrinkIcon('  local_drink  ')).toEqual({ lucideIcon: CupSoda, emoji: null });
    expect(resolveDrinkIcon('cup_soda')).toEqual({ lucideIcon: CupSoda, emoji: null });
    expect(resolveDrinkIcon('water_drop')).toEqual({ lucideIcon: GlassWater, emoji: null });
    expect(resolveDrinkIcon('glass_water')).toEqual({ lucideIcon: GlassWater, emoji: null });
    expect(resolveDrinkIcon('local_bar')).toEqual({ lucideIcon: Martini, emoji: null });
    expect(resolveDrinkIcon('martini')).toEqual({ lucideIcon: Martini, emoji: null });
    expect(resolveDrinkIcon('wine_bar')).toEqual({ lucideIcon: Wine, emoji: null });
    expect(resolveDrinkIcon('wine')).toEqual({ lucideIcon: Wine, emoji: null });
    expect(resolveDrinkIcon('liquor')).toEqual({ lucideIcon: Flame, emoji: null });
    expect(resolveDrinkIcon('flame')).toEqual({ lucideIcon: Flame, emoji: null });
    expect(resolveDrinkIcon('coffee')).toEqual({ lucideIcon: Coffee, emoji: null });
  });

  it('passes short non-ASCII emojis through unchanged', () => {
    expect(resolveDrinkIcon('🍺')).toEqual({ lucideIcon: null, emoji: '🍺' });
    expect(resolveDrinkIcon('  🥤  ')).toEqual({ lucideIcon: null, emoji: '🥤' });
    expect(resolveDrinkIcon('🍸')).toEqual({ lucideIcon: null, emoji: '🍸' });
  });

  it('falls back to Beer for unknown ASCII slugs, punctuation, and injection payloads', () => {
    expect(resolveDrinkIcon('unknown_icon')).toEqual({ lucideIcon: Beer, emoji: null });
    expect(resolveDrinkIcon('custom-slug-123')).toEqual({ lucideIcon: Beer, emoji: null });
    expect(resolveDrinkIcon('<script>')).toEqual({ lucideIcon: Beer, emoji: null });
    expect(resolveDrinkIcon('---')).toEqual({ lucideIcon: Beer, emoji: null });
    expect(resolveDrinkIcon('🍺🍺🍺🍺🍺')).toEqual({ lucideIcon: Beer, emoji: null });
  });

  it('returns null icon and emoji for empty or missing values', () => {
    expect(resolveDrinkIcon(null)).toEqual({ lucideIcon: null, emoji: null });
    expect(resolveDrinkIcon(undefined)).toEqual({ lucideIcon: null, emoji: null });
    expect(resolveDrinkIcon('')).toEqual({ lucideIcon: null, emoji: null });
    expect(resolveDrinkIcon('   ')).toEqual({ lucideIcon: null, emoji: null });
  });
});

describe('formatShortDate', () => {
  it('formats ISO YYYY-MM-DD dates in German DD.MM.YYYY without timezone shift', () => {
    expect(formatShortDate('2026-12-31')).toBe('31.12.2026');
    expect(formatShortDate('2026-01-05')).toBe('05.01.2026');
  });

  it('handles full ISO timestamps and returns raw or empty safely for invalid values', () => {
    expect(formatShortDate('2026-03-09T12:00:00Z')).toBe('09.03.2026');
    expect(formatShortDate('')).toBe('');
    expect(formatShortDate('not-a-date')).toBe('');
  });
});
