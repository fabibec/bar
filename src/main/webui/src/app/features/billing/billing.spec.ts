import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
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
    htmlBody:
      '<!DOCTYPE html><html><head><style>.invoice-card{color:#18181b;}</style></head><body><script>window.evil=1</script><div class="invoice-card"><p>Hallo Bob</p></div></body></html>',
    textBody: 'Hallo Bob — Rechnung BAR-2026-0020',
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

  it('previews outbox HTML inside an iframe with sandbox="" without Angular sanitizer warnings', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    try {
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
      ) as HTMLElement;
      outboxBtn.click();
      fixture.detectChanges();
      await settle(fixture);

      const iframe = fixture.nativeElement.querySelector(
        '[data-testid="outbox-preview-iframe"]',
      ) as HTMLIFrameElement | null;
      expect(iframe).not.toBeNull();
      expect(iframe?.getAttribute('sandbox')).toBe('');
      expect(iframe?.srcdoc).toContain('<style>.invoice-card{color:#18181b;}</style>');
      expect(iframe?.srcdoc).toContain('Hallo Bob');
      expect(iframe?.srcdoc).not.toContain('unsafe:');

      const sanitizeWarnings = warnSpy.mock.calls.filter((args) =>
        args.some((arg) => String(arg).includes('sanitizing HTML')),
      );
      expect(sanitizeWarnings).toHaveLength(0);
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('toggles between Vorschau and Nur Text in outbox preview and resets on reopen', async () => {
    const fixture = TestBed.createComponent(BillingComponent);
    fixture.detectChanges();
    await flushInitial(httpMock, fixture);

    const el = fixture.nativeElement as HTMLElement;
    const mainTabs = Array.from(el.querySelectorAll('[role="tab"]')) as HTMLButtonElement[];
    mainTabs[2].click();
    fixture.detectChanges();

    const outboxRow = el.querySelector('[data-testid="outbox-row-5"]') as HTMLElement;
    outboxRow.click();
    fixture.detectChanges();
    await settle(fixture);

    expect(el.querySelector('[data-testid="outbox-preview-iframe"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="outbox-preview-text"]')).toBeNull();

    const previewTabs = Array.from(
      el.querySelectorAll('[data-testid="outbox-preview-tabs"] [role="tab"]'),
    ) as HTMLButtonElement[];
    expect(previewTabs).toHaveLength(2);
    expect(previewTabs[0].textContent?.trim()).toBe('Vorschau');
    expect(previewTabs[1].textContent?.trim()).toBe('Nur Text');

    previewTabs[1].click();
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="outbox-preview-iframe"]')).toBeNull();
    const textPreview = el.querySelector('[data-testid="outbox-preview-text"]') as HTMLElement;
    expect(textPreview).not.toBeNull();
    expect(textPreview.textContent).toContain('Hallo Bob — Rechnung BAR-2026-0020');

    previewTabs[0].click();
    fixture.detectChanges();
    await settle(fixture);

    const restoredIframe = el.querySelector(
      '[data-testid="outbox-preview-iframe"]',
    ) as HTMLIFrameElement | null;
    expect(restoredIframe).not.toBeNull();
    expect(restoredIframe?.getAttribute('sandbox')).toBe('');
    expect(restoredIframe?.srcdoc).toContain('Hallo Bob');

    // Switch back to text, then reopen outbox item -> must reset to HTML preview
    previewTabs[1].click();
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="outbox-preview-text"]')).not.toBeNull();

    outboxRow.click();
    fixture.detectChanges();
    await settle(fixture);
    expect(el.querySelector('[data-testid="outbox-preview-iframe"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="outbox-preview-text"]')).toBeNull();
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

  it('uses block labels in invoice run dialog and scrollbar-none on invoice filter strip', async () => {
    const fixture = TestBed.createComponent(BillingComponent);
    fixture.detectChanges();
    await flushInitial(httpMock, fixture);

    const el = fixture.nativeElement as HTMLElement;
    const openRunBtn = el.querySelector(
      '[data-testid="open-run-invoices-btn"]',
    ) as HTMLButtonElement;
    openRunBtn.click();
    fixture.detectChanges();

    const noteLabel = el.querySelector('label[for="run-note"]') as HTMLLabelElement | null;
    expect(noteLabel).not.toBeNull();
    expect(noteLabel?.className).toContain('block');

    const tabButtons = Array.from(el.querySelectorAll('[role="tab"]')) as HTMLButtonElement[];
    tabButtons[1].click();
    fixture.detectChanges();

    const filterStrip = el.querySelector(
      '[data-testid="invoice-filter-strip"]',
    ) as HTMLElement | null;
    expect(filterStrip).not.toBeNull();
    expect(filterStrip?.className).toContain('scrollbar-none');
    expect(filterStrip?.innerHTML).not.toContain('text-white');
  });

  it('paginates Salden (10 per page) and resets to page 1 when search changes', async () => {
    const fixture = TestBed.createComponent(BillingComponent);
    fixture.detectChanges();

    const manyUsers: UserDto[] = Array.from({ length: 13 }, (_, idx) => ({
      id: idx + 1,
      username: `member${idx + 1}`,
      displayName: `Mitglied ${String(idx + 1).padStart(2, '0')}`,
      email: `member${idx + 1}@example.test`,
      avatarColor: '#18181b',
      active: true,
      roles: ['member'],
      createdAt: '2026-01-01T00:00:00Z',
    }));
    const manyBalances: BalanceDto[] = manyUsers.map((u, idx) => ({
      userId: u.id,
      openEntriesCents: (13 - idx) * 100,
      openEntriesCount: 1,
      openInvoicesCents: 0,
      openInvoicesCount: 0,
      totalDueCents: (13 - idx) * 100,
    }));

    httpMock.expectOne('/api/balances').flush(manyBalances);
    httpMock.expectOne('/api/users').flush(manyUsers);
    httpMock.expectOne('/api/invoices').flush(INVOICES);
    httpMock.expectOne('/api/outbox?limit=100').flush(OUTBOX);
    await settle(fixture);

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).toContain('Mitglied 01');
    expect(el.textContent).toContain('Mitglied 10');
    expect(el.textContent).not.toContain('Mitglied 11');
    expect(
      el.querySelector('[data-testid="balances-pagination"] [data-testid="pagination-status"]')
        ?.textContent,
    ).toContain('1–10 von 13 Einträge');

    const nextBtn = el.querySelector(
      '[data-testid="balances-pagination"] [data-testid="pagination-next"]',
    ) as HTMLButtonElement;
    nextBtn.click();
    fixture.detectChanges();

    expect(el.textContent).toContain('Mitglied 11');
    expect(el.textContent).toContain('Mitglied 13');
    expect(el.textContent).not.toContain('Mitglied 01');

    const searchInput = el.querySelector(
      '[data-testid="balance-search-input"]',
    ) as HTMLInputElement;
    searchInput.value = 'Mitglied 01';
    searchInput.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    expect(el.textContent).toContain('Mitglied 01');
    expect(el.textContent).not.toContain('Mitglied 11');
  });

  it('paginates Rechnungen (10 per page) and resets to page 1 when filter changes', async () => {
    const fixture = TestBed.createComponent(BillingComponent);
    fixture.detectChanges();

    const manyInvoices: InvoiceSummaryDto[] = Array.from({ length: 14 }, (_, idx) => ({
      ...INVOICES[0],
      id: idx + 1,
      invoiceNumber: `BAR-2026-${String(idx + 1).padStart(4, '0')}`,
      status: idx < 12 ? 'OPEN' : 'PAID',
      remainingCents: idx < 12 ? 800 : 0,
      paidCents: idx < 12 ? 200 : 1000,
    }));

    httpMock.expectOne('/api/balances').flush(BALANCES);
    httpMock.expectOne('/api/users').flush(USERS);
    httpMock.expectOne('/api/invoices').flush(manyInvoices);
    httpMock.expectOne('/api/outbox?limit=100').flush(OUTBOX);
    await settle(fixture);

    const el = fixture.nativeElement as HTMLElement;
    const tabs = Array.from(el.querySelectorAll('[role="tab"]')) as HTMLButtonElement[];
    tabs[1].click();
    fixture.detectChanges();

    expect(el.textContent).toContain('BAR-2026-0001');
    expect(el.textContent).toContain('BAR-2026-0010');
    expect(el.textContent).not.toContain('BAR-2026-0011');
    expect(
      el.querySelector('[data-testid="invoices-pagination"] [data-testid="pagination-status"]')
        ?.textContent,
    ).toContain('1–10 von 14 Rechnungen');

    const nextBtn = el.querySelector(
      '[data-testid="invoices-pagination"] [data-testid="pagination-next"]',
    ) as HTMLButtonElement;
    nextBtn.click();
    fixture.detectChanges();

    expect(el.textContent).toContain('BAR-2026-0011');
    expect(el.textContent).toContain('BAR-2026-0014');
    expect(el.textContent).not.toContain('BAR-2026-0001');

    const filterBtns = Array.from(
      el.querySelectorAll('[data-testid="invoice-filter-strip"] button'),
    ) as HTMLButtonElement[];
    const paidFilterBtn = filterBtns.find((btn) => btn.textContent?.trim() === 'Bezahlt');
    expect(paidFilterBtn).toBeDefined();
    paidFilterBtn?.click();
    fixture.detectChanges();

    expect(el.textContent).toContain('BAR-2026-0013');
    expect(el.textContent).toContain('BAR-2026-0014');
    expect(el.textContent).not.toContain('BAR-2026-0001');
  });

  it('paginates Postfach emails (10 per page)', async () => {
    const fixture = TestBed.createComponent(BillingComponent);
    fixture.detectChanges();

    const manyOutbox: EmailOutboxDto[] = Array.from({ length: 12 }, (_, idx) => ({
      ...OUTBOX[0],
      id: idx + 1,
      subject: `Rechnung Mail #${String(idx + 1).padStart(2, '0')}`,
    }));

    httpMock.expectOne('/api/balances').flush(BALANCES);
    httpMock.expectOne('/api/users').flush(USERS);
    httpMock.expectOne('/api/invoices').flush(INVOICES);
    httpMock.expectOne('/api/outbox?limit=100').flush(manyOutbox);
    await settle(fixture);

    const el = fixture.nativeElement as HTMLElement;
    const tabs = Array.from(el.querySelectorAll('[role="tab"]')) as HTMLButtonElement[];
    tabs[2].click();
    fixture.detectChanges();

    expect(el.textContent).toContain('Rechnung Mail #01');
    expect(el.textContent).toContain('Rechnung Mail #10');
    expect(el.textContent).not.toContain('Rechnung Mail #11');
    expect(
      el.querySelector('[data-testid="outbox-pagination"] [data-testid="pagination-status"]')
        ?.textContent,
    ).toContain('1–10 von 12 E-Mails');

    const nextBtn = el.querySelector(
      '[data-testid="outbox-pagination"] [data-testid="pagination-next"]',
    ) as HTMLButtonElement;
    nextBtn.click();
    fixture.detectChanges();

    expect(el.textContent).toContain('Rechnung Mail #11');
    expect(el.textContent).toContain('Rechnung Mail #12');
    expect(el.textContent).not.toContain('Rechnung Mail #01');
  });
});
