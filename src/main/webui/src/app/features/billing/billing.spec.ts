import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { UserDto } from '../../core/api.models';
import type {
  BalanceDto,
  EmailOutboxDto,
  InvoiceDetailDto,
  InvoiceSummaryDto,
} from '../../core/billing.service';
import { BillingComponent } from './billing';

const USERS: UserDto[] = [
  {
    id: 2,
    username: 'bob',
    displayName: 'Bob',
    email: 'bob@example.test',
    avatarColor: '#34c759',
    active: true,
    roles: ['member'],
    createdAt: '2026-01-01T00:00:00Z',
  },
];

const BALANCES: BalanceDto[] = [
  {
    userId: 2,
    openEntriesCents: 600,
    openEntriesCount: 2,
    openInvoicesCents: 1000,
    openInvoicesCount: 1,
    totalDueCents: 1600,
  },
];

const INVOICES: InvoiceSummaryDto[] = [
  {
    id: 20,
    invoiceNumber: 'BAR-2026-0020',
    userId: 2,
    userDisplayName: 'Bob',
    userEmail: 'bob@example.test',
    status: 'OPEN',
    totalCents: 1000,
    paidCents: 200,
    remainingCents: 800,
    dueDate: '2026-05-01',
    note: null,
    emailStatus: 'NOT_SENT',
    emailSentAt: null,
    createdAt: '2026-04-15T09:00:00Z',
    voidedAt: null,
  },
];

const OUTBOX: EmailOutboxDto[] = [
  {
    id: 5,
    invoiceId: 20,
    recipientEmail: 'bob@example.test',
    subject: 'Rechnung BAR-2026-0020',
    htmlBody: '<html><body><script>window.evil=1</script><p>Hallo Bob</p></body></html>',
    textBody: 'Hallo Bob',
    status: 'SENT',
    errorMessage: null,
    createdAt: '2026-04-15T10:00:00Z',
    sentAt: '2026-04-15T10:00:05Z',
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
  httpMock.expectOne('/api/balances').flush(BALANCES);
  httpMock.expectOne('/api/users').flush(USERS);
  httpMock.expectOne('/api/invoices').flush(INVOICES);
  httpMock.expectOne('/api/outbox?limit=100').flush(OUTBOX);
  await settle(fixture);
}

describe('BillingComponent', () => {
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [BillingComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();

    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('triggers invoice run after confirmation dialog', async () => {
    const fixture = TestBed.createComponent(BillingComponent);
    fixture.detectChanges();
    await flushInitial(httpMock, fixture);

    const openRunBtn = fixture.nativeElement.querySelector(
      '[data-testid="open-run-invoices-btn"]',
    ) as HTMLButtonElement;
    openRunBtn.click();
    fixture.detectChanges();

    const confirmBtn = fixture.nativeElement.querySelector(
      '[data-testid="confirm-run-invoices-btn"]',
    ) as HTMLButtonElement;
    confirmBtn.click();
    fixture.detectChanges();

    const runReq = httpMock.expectOne('/api/invoices/run');
    expect(runReq.request.method).toBe('POST');
    runReq.flush({ invoices: INVOICES, createdCount: 1, totalCents: 600 });
    await settle(fixture);

    await flushInitial(httpMock, fixture);
  });

  it('rejects payment amount greater than remaining balance without hitting API', async () => {
    const fixture = TestBed.createComponent(BillingComponent);
    fixture.detectChanges();
    await flushInitial(httpMock, fixture);

    const tabButtons = Array.from(
      fixture.nativeElement.querySelectorAll('[role="tab"]'),
    ) as HTMLButtonElement[];
    tabButtons[1].click();
    fixture.detectChanges();

    const invBtn = fixture.nativeElement.querySelector(
      '[data-testid="billing-invoice-row-20"]',
    ) as HTMLButtonElement;
    invBtn.click();
    fixture.detectChanges();

    const detail: InvoiceDetailDto = {
      ...INVOICES[0],
      createdBy: 1,
      voidedBy: null,
      lineItems: [{ label: 'Bier', quantity: 4, unitPriceCents: 250, totalCents: 1000 }],
      entries: [],
      payments: [
        {
          id: 1,
          invoiceId: 20,
          amountCents: 200,
          method: 'Bar',
          note: 'Anzahlung',
          recordedBy: 1,
          createdAt: '2026-04-16T10:00:00Z',
        },
      ],
      paypalUrl: null,
      iban: null,
      accountHolder: null,
    };
    httpMock.expectOne('/api/invoices/20').flush(detail);
    await settle(fixture);

    const amountInput = fixture.nativeElement.querySelector(
      '[data-testid="payment-amount-input"]',
    ) as HTMLInputElement;
    amountInput.value = '9,00';
    amountInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    const submitBtn = fixture.nativeElement.querySelector(
      '[data-testid="payment-submit-btn"]',
    ) as HTMLButtonElement;
    submitBtn.click();
    fixture.detectChanges();

    httpMock.expectNone('/api/invoices/20/payments');
    expect(fixture.nativeElement.textContent).toContain('übersteigt');
  });

  it('previews outbox HTML inside an iframe with sandbox=""', async () => {
    const fixture = TestBed.createComponent(BillingComponent);
    fixture.detectChanges();
    await flushInitial(httpMock, fixture);

    const tabButtons = Array.from(
      fixture.nativeElement.querySelectorAll('[role="tab"]'),
    ) as HTMLButtonElement[];
    tabButtons[2].click();
    fixture.detectChanges();

    const outboxBtn = fixture.nativeElement.querySelector(
      '[data-testid="outbox-row-5"]',
    ) as HTMLButtonElement;
    outboxBtn.click();
    fixture.detectChanges();

    const iframe = fixture.nativeElement.querySelector(
      '[data-testid="outbox-preview-iframe"]',
    ) as HTMLIFrameElement | null;
    expect(iframe).not.toBeNull();
    expect(iframe?.getAttribute('sandbox')).toBe('');
    expect(iframe?.getAttribute('srcdoc')).toContain('Hallo Bob');
  });

  it('filters balances by displayName case-insensitively and clears search', async () => {
    const fixture = TestBed.createComponent(BillingComponent);
    fixture.detectChanges();

    const manyUsers: UserDto[] = [
      ...USERS,
      {
        id: 3,
        username: 'alice',
        displayName: 'Alice Wonder',
        email: 'alice@example.test',
        avatarColor: '#007aff',
        active: true,
        roles: ['member'],
        createdAt: '2026-01-02T00:00:00Z',
      },
    ];
    const manyBalances: BalanceDto[] = [
      ...BALANCES,
      {
        userId: 3,
        openEntriesCents: 250,
        openEntriesCount: 1,
        openInvoicesCents: 0,
        openInvoicesCount: 0,
        totalDueCents: 250,
      },
    ];

    httpMock.expectOne('/api/balances').flush(manyBalances);
    httpMock.expectOne('/api/users').flush(manyUsers);
    httpMock.expectOne('/api/invoices').flush(INVOICES);
    httpMock.expectOne('/api/outbox?limit=100').flush(OUTBOX);
    await settle(fixture);

    const searchInput = fixture.nativeElement.querySelector(
      '[data-testid="balance-search-input"]',
    ) as HTMLInputElement;
    expect(searchInput).not.toBeNull();

    searchInput.value = 'alice';
    searchInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;
    expect(el.textContent).toContain('Alice Wonder');
    expect(el.textContent).not.toContain('Bob');
    expect(el.textContent).toContain('1 von 2');

    const clearBtn = el.querySelector('[data-testid="balance-search-clear"]') as HTMLButtonElement;
    clearBtn.click();
    fixture.detectChanges();

    expect(el.textContent).toContain('Alice Wonder');
    expect(el.textContent).toContain('Bob');
  });

  it('shows hint when total positive unbilled balance is zero', async () => {
    const fixture = TestBed.createComponent(BillingComponent);
    fixture.detectChanges();

    const negativeBalances: BalanceDto[] = [
      {
        userId: 2,
        openEntriesCents: -250,
        openEntriesCount: 1,
        openInvoicesCents: 0,
        openInvoicesCount: 0,
        totalDueCents: -250,
      },
    ];

    httpMock.expectOne('/api/balances').flush(negativeBalances);
    httpMock.expectOne('/api/users').flush(USERS);
    httpMock.expectOne('/api/invoices').flush(INVOICES);
    httpMock.expectOne('/api/outbox?limit=100').flush(OUTBOX);
    await settle(fixture);

    const el: HTMLElement = fixture.nativeElement;
    const hint = el.querySelector('[data-testid="no-positive-entries-hint"]');
    expect(hint?.textContent).toContain('Keine positiven offenen Posten zum Abrechnen');

    const runBtn = el.querySelector('[data-testid="open-run-invoices-btn"]') as HTMLButtonElement;
    expect(runBtn.disabled).toBe(true);
  });
});
