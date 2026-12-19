import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { UserDto } from '../../core/api.models';
import { AuthService } from '../../core/auth.service';
import type {
  BalanceDto,
  DrinkEntryDto,
  InvoiceDetailDto,
  InvoiceSummaryDto,
} from '../../core/billing.service';
import { AccountComponent } from './account';

const TEST_USER: UserDto = {
  id: 7,
  username: 'alice',
  displayName: 'Alice',
  email: 'alice@example.test',
  avatarColor: '#007aff',
  active: true,
  roles: ['member'],
  createdAt: '2026-01-01T00:00:00Z',
};

const BALANCE: BalanceDto = {
  userId: 7,
  openEntriesCents: 550,
  openEntriesCount: 2,
  openInvoicesCents: 1200,
  openInvoicesCount: 1,
  totalDueCents: 1750,
};

const INVOICES: InvoiceSummaryDto[] = [
  {
    id: 10,
    invoiceNumber: 'BAR-2026-0010',
    userId: 7,
    userDisplayName: 'Alice',
    userEmail: 'alice@example.test',
    status: 'OPEN',
    totalCents: 1200,
    paidCents: 0,
    remainingCents: 1200,
    dueDate: '2026-05-01',
    note: null,
    emailStatus: 'SENT',
    emailSentAt: '2026-04-15T10:00:00Z',
    createdAt: '2026-04-15T09:00:00Z',
    voidedAt: null,
  },
];

const ENTRIES: DrinkEntryDto[] = [
  {
    id: 1,
    targetUserId: 7,
    targetDisplayName: 'Alice',
    actorUserId: 7,
    actorDisplayName: 'Alice',
    drinkId: 1,
    label: 'Pils 0,5l',
    quantity: 2,
    unitPriceCents: 275,
    totalCents: 550,
    source: 'APP',
    note: null,
    invoiceId: null,
    createdAt: '2026-04-16T18:00:00Z',
  },
];

async function flushInitialLoad(
  httpMock: HttpTestingController,
  fixture: { whenStable(): Promise<unknown>; detectChanges(): void },
): Promise<void> {
  httpMock.expectOne('/api/balances/me').flush(BALANCE);
  httpMock.expectOne('/api/invoices?userId=7').flush(INVOICES);
  httpMock.expectOne('/api/entries?userId=7&onlyOpen=true&limit=20').flush(ENTRIES);
  await settle(fixture);
}

async function settle(fixture: {
  whenStable(): Promise<unknown>;
  detectChanges(): void;
}): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
  await fixture.whenStable();
  fixture.detectChanges();
}

describe('AccountComponent', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [AccountComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();

    const auth = TestBed.inject(AuthService);
    auth.setStateForTesting({
      config: {
        authMode: 'dev',
        zitadelIssuer: '',
        zitadelClientId: '',
        zitadelScope: 'openid profile email',
        barName: 'Kellerbar',
      },
      user: TEST_USER,
      devUserId: 7,
    });
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('renders calm solid balance card without harsh gradient, plus invoices and open entries', async () => {
    const fixture = TestBed.createComponent(AccountComponent);
    fixture.detectChanges();
    await flushInitialLoad(httpMock, fixture);

    const el = fixture.nativeElement as HTMLElement;
    const text = el.textContent ?? '';
    expect(text).toContain('Gesamt offen');
    expect(text).toContain('17,50 €');
    expect(text).toContain('5,50 €');
    expect(text).toContain('12,00 €');
    expect(text).toContain('BAR-2026-0010');
    expect(text).toContain('Pils 0,5l');

    const balanceCard = el.querySelector(
      '[data-testid="account-balance-card"]',
    ) as HTMLElement | null;
    expect(balanceCard).not.toBeNull();
    expect(balanceCard?.className).toContain('hig-card');
    expect(balanceCard?.className).not.toContain('bg-gradient-to-br');
    expect(el.innerHTML).not.toContain('bg-gradient-to-br');
  });

  it('opens invoice detail modal and renders safe paypal.me link only', async () => {
    const fixture = TestBed.createComponent(AccountComponent);
    fixture.detectChanges();
    await flushInitialLoad(httpMock, fixture);

    const invoiceBtn = fixture.nativeElement.querySelector(
      '[data-testid="invoice-row-10"]',
    ) as HTMLButtonElement;
    invoiceBtn.click();
    fixture.detectChanges();

    const safeDetail: InvoiceDetailDto = {
      ...INVOICES[0],
      createdBy: 1,
      voidedBy: null,
      lineItems: [{ label: 'Cola', quantity: 4, unitPriceCents: 300, totalCents: 1200 }],
      entries: [],
      payments: [],
      paypalUrl: 'https://paypal.me/kellerbar/12.00EUR',
      iban: 'DE89370400440532013000',
      accountHolder: 'Kellerbar e.V.',
    };
    httpMock.expectOne('/api/invoices/10').flush(safeDetail);
    await settle(fixture);

    const paypalLink = fixture.nativeElement.querySelector(
      '[data-testid="paypal-link"]',
    ) as HTMLAnchorElement | null;
    expect(paypalLink).not.toBeNull();
    expect(paypalLink?.getAttribute('href')).toBe('https://paypal.me/kellerbar/12.00EUR');
    expect(fixture.nativeElement.textContent).toContain('Cola');
    expect(fixture.nativeElement.textContent).toContain('DE89370400440532013000');
  });

  it('rejects non-paypal.me URLs in invoice detail modal', async () => {
    const fixture = TestBed.createComponent(AccountComponent);
    fixture.detectChanges();
    await flushInitialLoad(httpMock, fixture);

    const invoiceBtn = fixture.nativeElement.querySelector(
      '[data-testid="invoice-row-10"]',
    ) as HTMLButtonElement;
    invoiceBtn.click();
    fixture.detectChanges();

    const unsafeDetail: InvoiceDetailDto = {
      ...INVOICES[0],
      createdBy: 1,
      voidedBy: null,
      lineItems: [],
      entries: [],
      payments: [],
      paypalUrl: 'javascript:alert(1)',
      iban: null,
      accountHolder: null,
    };
    httpMock.expectOne('/api/invoices/10').flush(unsafeDetail);
    await settle(fixture);

    const paypalLink = fixture.nativeElement.querySelector(
      '[data-testid="paypal-link"]',
    ) as HTMLAnchorElement | null;
    expect(paypalLink).toBeNull();
  });

  it('paginates Meine Rechnungen (6 per page)', async () => {
    const fixture = TestBed.createComponent(AccountComponent);
    fixture.detectChanges();

    const manyInvoices: InvoiceSummaryDto[] = Array.from({ length: 8 }, (_, idx) => ({
      ...INVOICES[0],
      id: idx + 1,
      invoiceNumber: `BAR-2026-${String(idx + 1).padStart(4, '0')}`,
    }));

    httpMock.expectOne('/api/balances/me').flush(BALANCE);
    httpMock.expectOne('/api/invoices?userId=7').flush(manyInvoices);
    httpMock.expectOne('/api/entries?userId=7&onlyOpen=true&limit=20').flush(ENTRIES);
    await settle(fixture);

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('BAR-2026-0001');
    expect(el.textContent).toContain('BAR-2026-0006');
    expect(el.textContent).not.toContain('BAR-2026-0007');
    expect(
      el.querySelector(
        '[data-testid="account-invoices-pagination"] [data-testid="pagination-status"]',
      )?.textContent,
    ).toContain('1–6 von 8 Rechnungen');

    const nextBtn = el.querySelector(
      '[data-testid="account-invoices-pagination"] [data-testid="pagination-next"]',
    ) as HTMLButtonElement;
    nextBtn.click();
    fixture.detectChanges();

    expect(el.textContent).toContain('BAR-2026-0007');
    expect(el.textContent).toContain('BAR-2026-0008');
    expect(el.textContent).not.toContain('BAR-2026-0001');
  });

  it('paginates offene Strichliste entries (8 per page)', async () => {
    const fixture = TestBed.createComponent(AccountComponent);
    fixture.detectChanges();

    const manyEntries: DrinkEntryDto[] = Array.from({ length: 10 }, (_, idx) => ({
      ...ENTRIES[0],
      id: idx + 1,
      label: `Getränk #${String(idx + 1).padStart(2, '0')}`,
    }));

    httpMock.expectOne('/api/balances/me').flush(BALANCE);
    httpMock.expectOne('/api/invoices?userId=7').flush(INVOICES);
    httpMock.expectOne('/api/entries?userId=7&onlyOpen=true&limit=20').flush(manyEntries);
    await settle(fixture);

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Getränk #01');
    expect(el.textContent).toContain('Getränk #08');
    expect(el.textContent).not.toContain('Getränk #09');
    expect(
      el.querySelector(
        '[data-testid="account-entries-pagination"] [data-testid="pagination-status"]',
      )?.textContent,
    ).toContain('1–8 von 10 Einträge');

    const nextBtn = el.querySelector(
      '[data-testid="account-entries-pagination"] [data-testid="pagination-next"]',
    ) as HTMLButtonElement;
    nextBtn.click();
    fixture.detectChanges();

    expect(el.textContent).toContain('Getränk #09');
    expect(el.textContent).toContain('Getränk #10');
    expect(el.textContent).not.toContain('Getränk #01');
  });
});
