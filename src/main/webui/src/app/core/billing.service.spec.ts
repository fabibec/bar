import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  BillingService,
  formatEur,
  isSafePaypalUrl,
  isValidKioskPin,
  parseEurToCents,
} from './billing.service';

describe('BillingService helpers', () => {
  describe('formatEur', () => {
    it('formats positive, zero, and negative integer cents in German format', () => {
      expect(formatEur(0)).toBe('0,00 €');
      expect(formatEur(50)).toBe('0,50 €');
      expect(formatEur(250)).toBe('2,50 €');
      expect(formatEur(123456)).toBe('1.234,56 €');
      expect(formatEur(-350)).toBe('-3,50 €');
    });

    it('throws for non-integer or non-finite values', () => {
      expect(() => formatEur(1.5)).toThrow();
      expect(() => formatEur(Number.NaN)).toThrow();
    });
  });

  describe('parseEurToCents', () => {
    it('parses German comma and dot formats accurately to integer cents', () => {
      expect(parseEurToCents('2,50')).toBe(250);
      expect(parseEurToCents('2.50')).toBe(250);
      expect(parseEurToCents('12')).toBe(1200);
      expect(parseEurToCents('0,99')).toBe(99);
      expect(parseEurToCents(' 15,5 € ')).toBe(1550);
      expect(parseEurToCents('1.234,56', 2000)).toBe(123456);
    });

    it('rejects negative, zero, NaN, malformed, and overflow inputs', () => {
      expect(parseEurToCents('')).toBeNull();
      expect(parseEurToCents('0')).toBeNull();
      expect(parseEurToCents('0,00')).toBeNull();
      expect(parseEurToCents('-2,50')).toBeNull();
      expect(parseEurToCents('abc')).toBeNull();
      expect(parseEurToCents('1,234')).toBeNull();
      expect(parseEurToCents('1000,01', 1000)).toBeNull();
      expect(parseEurToCents('9999', 50)).toBeNull();
    });
  });

  describe('isSafePaypalUrl', () => {
    it('allows only https://paypal.me/ and https://www.paypal.me/ URLs with a path', () => {
      expect(isSafePaypalUrl('https://paypal.me/example/12.50EUR')).toBe(true);
      expect(isSafePaypalUrl('https://www.paypal.me/example/5.00EUR')).toBe(true);
      expect(isSafePaypalUrl('HTTPS://PAYPAL.ME/club/10.00EUR')).toBe(true);
    });

    it('rejects javascript:, http:, lookalike hosts, credentials, ports, and empty paths', () => {
      expect(isSafePaypalUrl(null)).toBe(false);
      expect(isSafePaypalUrl('')).toBe(false);
      expect(isSafePaypalUrl('javascript:alert(1)')).toBe(false);
      expect(isSafePaypalUrl('http://paypal.me/example/5.00EUR')).toBe(false);
      expect(isSafePaypalUrl('https://paypal.me.evil.test/example/5.00EUR')).toBe(false);
      expect(isSafePaypalUrl('https://evil.test/https://paypal.me/example')).toBe(false);
      expect(isSafePaypalUrl('https://user:pass@paypal.me/example/5.00EUR')).toBe(false);
      expect(isSafePaypalUrl('https://paypal.me:8443/example/5.00EUR')).toBe(false);
      expect(isSafePaypalUrl('https://paypal.me/')).toBe(false);
      expect(isSafePaypalUrl('https://paypal.me/example/../other')).toBe(false);
      expect(isSafePaypalUrl('https://paypal.me/example\\evil')).toBe(false);
    });
  });

  describe('isValidKioskPin', () => {
    it('accepts 4 to 8 ASCII digits only', () => {
      expect(isValidKioskPin('1234')).toBe(true);
      expect(isValidKioskPin('12345678')).toBe(true);
      expect(isValidKioskPin('123')).toBe(false);
      expect(isValidKioskPin('123456789')).toBe(false);
      expect(isValidKioskPin('12ab')).toBe(false);
      expect(isValidKioskPin(' 1234 ')).toBe(false);
    });
  });
});

describe('BillingService HTTP endpoints', () => {
  let service: BillingService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(BillingService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('calls balances endpoints', () => {
    service.getMyBalance().subscribe((res) => {
      expect(res.totalDueCents).toBe(500);
    });
    const reqMe = httpMock.expectOne('/api/balances/me');
    expect(reqMe.request.method).toBe('GET');
    reqMe.flush({
      userId: 1,
      openEntriesCents: 200,
      openEntriesCount: 1,
      openInvoicesCents: 300,
      openInvoicesCount: 1,
      totalDueCents: 500,
    });

    service.getAllBalances().subscribe((rows) => {
      expect(rows.length).toBe(1);
    });
    const reqAll = httpMock.expectOne('/api/balances');
    expect(reqAll.request.method).toBe('GET');
    reqAll.flush([
      {
        userId: 1,
        openEntriesCents: 200,
        openEntriesCount: 1,
        openInvoicesCents: 300,
        openInvoicesCount: 1,
        totalDueCents: 500,
      },
    ]);
  });

  it('calls invoice run, list, detail, payment, delete payment, void, and send-email', () => {
    service.runInvoices({ note: 'Dezember' }).subscribe();
    const runReq = httpMock.expectOne('/api/invoices/run');
    expect(runReq.request.method).toBe('POST');
    expect(runReq.request.body).toEqual({ note: 'Dezember' });
    runReq.flush({ invoices: [], createdCount: 0, totalCents: 0 });

    service.listInvoices({ status: 'OPEN', userId: 7 }).subscribe();
    const listReq = httpMock.expectOne('/api/invoices?status=OPEN&userId=7');
    expect(listReq.request.method).toBe('GET');
    listReq.flush([]);

    service.getInvoice(42).subscribe();
    const detailReq = httpMock.expectOne('/api/invoices/42');
    expect(detailReq.request.method).toBe('GET');
    detailReq.flush({});

    service.recordPayment(42, { amountCents: 500, method: 'PayPal', note: 'Ref 1' }).subscribe();
    const payReq = httpMock.expectOne('/api/invoices/42/payments');
    expect(payReq.request.method).toBe('POST');
    expect(payReq.request.body).toEqual({ amountCents: 500, method: 'PayPal', note: 'Ref 1' });
    payReq.flush({});

    service.deletePayment(42, 9).subscribe();
    const delPayReq = httpMock.expectOne('/api/invoices/42/payments/9');
    expect(delPayReq.request.method).toBe('DELETE');
    delPayReq.flush({});

    service.voidInvoice(42).subscribe();
    const voidReq = httpMock.expectOne('/api/invoices/42/void');
    expect(voidReq.request.method).toBe('POST');
    voidReq.flush({});

    service.sendInvoiceEmail(42).subscribe();
    const emailReq = httpMock.expectOne('/api/invoices/42/send-email');
    expect(emailReq.request.method).toBe('POST');
    emailReq.flush({});
  });

  it('calls outbox, settings, catalog, heating, activity, and entries endpoints', () => {
    service.listOutbox(25).subscribe();
    const outboxReq = httpMock.expectOne('/api/outbox?limit=25');
    expect(outboxReq.request.method).toBe('GET');
    outboxReq.flush([]);

    service.getSettings().subscribe();
    const getSettingsReq = httpMock.expectOne('/api/settings');
    expect(getSettingsReq.request.method).toBe('GET');
    getSettingsReq.flush({});

    service
      .updateSettings({
        barName: 'Kellerbar',
        paypalMeTemplate: 'https://paypal.me/kellerbar',
        iban: 'DE89370400440532013000',
        accountHolder: 'Kellerbar e.V.',
        invoiceDueDays: 14,
        emailFromName: 'Kellerbar Kasse',
        emailIntro: 'Hallo!',
      })
      .subscribe();
    const putSettingsReq = httpMock.expectOne('/api/settings');
    expect(putSettingsReq.request.method).toBe('PUT');
    putSettingsReq.flush({});

    service.getCatalog(true).subscribe();
    const catReq = httpMock.expectOne('/api/catalog?includeInactive=true');
    expect(catReq.request.method).toBe('GET');
    catReq.flush({ categories: [], drinks: [] });

    service.createCategory({ name: 'Bier', color: '#007AFF', sortOrder: 0 }).subscribe();
    const createCatReq = httpMock.expectOne('/api/catalog/categories');
    expect(createCatReq.request.method).toBe('POST');
    createCatReq.flush({});

    service.updateCategory(1, { name: 'Softdrinks', color: '#34C759', sortOrder: 1 }).subscribe();
    const updCatReq = httpMock.expectOne('/api/catalog/categories/1');
    expect(updCatReq.request.method).toBe('PUT');
    updCatReq.flush({});

    service.deleteCategory(1).subscribe();
    const delCatReq = httpMock.expectOne('/api/catalog/categories/1');
    expect(delCatReq.request.method).toBe('DELETE');
    delCatReq.flush(null);

    service
      .createDrink({
        categoryId: 1,
        name: 'Pils',
        priceCents: 250,
        icon: 'beer',
        active: true,
        sortOrder: 0,
      })
      .subscribe();
    const createDrinkReq = httpMock.expectOne('/api/catalog/drinks');
    expect(createDrinkReq.request.method).toBe('POST');
    createDrinkReq.flush({});

    service
      .updateDrink(5, {
        categoryId: 1,
        name: 'Pils 0,5',
        priceCents: 300,
        icon: 'beer',
        active: true,
        sortOrder: 0,
      })
      .subscribe();
    const updDrinkReq = httpMock.expectOne('/api/catalog/drinks/5');
    expect(updDrinkReq.request.method).toBe('PUT');
    updDrinkReq.flush({});

    service.deleteDrink(5).subscribe();
    const delDrinkReq = httpMock.expectOne('/api/catalog/drinks/5');
    expect(delDrinkReq.request.method).toBe('DELETE');
    delDrinkReq.flush({ deleted: true, deactivated: false, drink: null });

    service.getHeating().subscribe();
    const getHeatReq = httpMock.expectOne('/api/heating');
    expect(getHeatReq.request.method).toBe('GET');
    getHeatReq.flush({});

    service
      .updateHeating({ targetTemperature: 21.5, hysteresisC: 0.5, shutdownTime: '02:00' })
      .subscribe();
    const putHeatReq = httpMock.expectOne('/api/heating');
    expect(putHeatReq.request.method).toBe('PUT');
    putHeatReq.flush({});

    service.listActivity({ category: 'DRINK', limit: 50 }).subscribe();
    const actReq = httpMock.expectOne('/api/activity?limit=50&category=DRINK');
    expect(actReq.request.method).toBe('GET');
    actReq.flush([]);

    service.listMyEntries(7).subscribe();
    const entReq = httpMock.expectOne('/api/entries?userId=7&onlyOpen=true&limit=20');
    expect(entReq.request.method).toBe('GET');
    entReq.flush([]);
  });
});
