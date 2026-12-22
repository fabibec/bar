import { Component, computed, inject, type OnInit, signal } from '@angular/core';
import {
  Check,
  Copy,
  CupSoda,
  ExternalLink,
  LucideAngularModule,
  RefreshCw,
  Wallet,
} from 'lucide-angular';
import { firstValueFrom } from 'rxjs';
import { AuthService } from '../../core/auth.service';
import {
  type BalanceDto,
  BillingService,
  type DrinkEntryDto,
  extractHttpErrorMessage,
  formatDateTime,
  formatEur,
  formatShortDate,
  type InvoiceDetailDto,
  type InvoiceStatus,
  type InvoiceSummaryDto,
  isSafePaypalUrl,
} from '../../core/billing.service';
import { LoggerService } from '../../core/logger.service';
import { ToastService } from '../../core/toast.service';
import {
  ZAlertComponent,
  ZBadgeComponent,
  type ZBadgeVariants,
  ZButtonComponent,
  ZCardComponent,
  ZCardContentDirective,
  ZCardDescriptionDirective,
  ZCardHeaderDirective,
  ZCardTitleDirective,
  ZDialogComponent,
  ZEmptyComponent,
  ZPaginationComponent,
  ZSeparatorComponent,
  ZSkeletonComponent,
  ZTableBodyDirective,
  ZTableCellDirective,
  ZTableDirective,
  ZTableHeadDirective,
  ZTableHeaderDirective,
  ZTableRowDirective,
} from '../../shared/components';
import { PasskeyManagerComponent } from './passkeys';

@Component({
  selector: 'app-account',
  standalone: true,
  imports: [
    LucideAngularModule,
    PasskeyManagerComponent,
    ZAlertComponent,
    ZBadgeComponent,
    ZButtonComponent,
    ZCardComponent,
    ZCardContentDirective,
    ZCardDescriptionDirective,
    ZCardHeaderDirective,
    ZCardTitleDirective,
    ZDialogComponent,
    ZEmptyComponent,
    ZPaginationComponent,
    ZSeparatorComponent,
    ZSkeletonComponent,
    ZTableBodyDirective,
    ZTableCellDirective,
    ZTableDirective,
    ZTableHeadDirective,
    ZTableHeaderDirective,
    ZTableRowDirective,
  ],
  template: `
    <section class="mx-auto max-w-2xl space-y-6">
      <header class="flex items-end justify-between gap-4">
        <div>
          <h1 class="text-[28px] font-bold tracking-tight text-[var(--text)]">Mein Konto</h1>
          <p class="mt-0.5 text-[14px] text-[var(--text-muted)]">
            Aktueller Stand, Rechnungen und offene Strichliste
          </p>
        </div>
        <button
          z-button
          variant="ghost"
          size="icon"
          type="button"
          aria-label="Aktualisieren"
          [disabled]="loading()"
          (click)="loadAll()"
        >
          <lucide-icon [img]="refreshIcon" [size]="18" [class.animate-spin]="loading()" />
        </button>
      </header>

      @if (errorMessage()) {
        <z-alert variant="destructive" title="Kontodaten konnten nicht geladen werden">
          <div class="mt-1 flex flex-wrap items-center justify-between gap-3">
            <span>{{ errorMessage() }}</span>
            <button z-button variant="outline" size="sm" type="button" (click)="loadAll()">
              Erneut laden
            </button>
          </div>
        </z-alert>
      }

      <!-- Calm flat monochrome ZardUI balance summary card -->
      @if (loading() && !balance()) {
        <z-skeleton class="h-44 w-full rounded-[var(--radius-card)]" />
      } @else {
        <z-card [padded]="false" data-testid="account-balance-card">
          <div z-card-header class="flex-row items-start justify-between gap-4 space-y-0 pb-4">
            <div>
              <p class="text-[12px] font-medium uppercase tracking-wider text-[var(--text-muted)]">
                Gesamt offen
              </p>
              <p
                class="mt-1.5 text-[40px] font-bold leading-none tracking-tight text-[var(--text)] tabular-nums"
                data-testid="account-total-due"
              >
                {{ formatEur(balance()?.totalDueCents ?? 0) }}
              </p>
            </div>
            <div
              class="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text-muted)]"
            >
              <lucide-icon [img]="walletIcon" [size]="20" />
            </div>
          </div>

          <div z-card-content>
            <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div class="rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]/60 p-3.5">
                <p class="text-[12px] font-medium text-[var(--text-muted)]">Offene Strichliste</p>
                <p class="mt-1 text-[18px] font-semibold text-[var(--text)] tabular-nums">
                  {{ formatEur(balance()?.openEntriesCents ?? 0) }}
                </p>
                <p class="mt-0.5 text-[12px] text-[var(--text-muted)] tabular-nums">
                  {{ balance()?.openEntriesCount ?? 0 }}
                  {{ (balance()?.openEntriesCount ?? 0) === 1 ? 'Eintrag' : 'Einträge' }}
                </p>
              </div>
              <div class="rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]/60 p-3.5">
                <p class="text-[12px] font-medium text-[var(--text-muted)]">Offene Rechnungen</p>
                <p class="mt-1 text-[18px] font-semibold text-[var(--text)] tabular-nums">
                  {{ formatEur(balance()?.openInvoicesCents ?? 0) }}
                </p>
                <p class="mt-0.5 text-[12px] text-[var(--text-muted)] tabular-nums">
                  {{ balance()?.openInvoicesCount ?? 0 }}
                  {{ (balance()?.openInvoicesCount ?? 0) === 1 ? 'Rechnung' : 'Rechnungen' }}
                </p>
              </div>
            </div>
          </div>
        </z-card>
      }

      <!-- Meine Rechnungen -->
      <section class="space-y-3">
        @if (loading() && invoices().length === 0) {
          <div class="space-y-2.5">
            <z-skeleton class="h-[72px] w-full rounded-[var(--radius-card)]" />
            <z-skeleton class="h-[72px] w-full rounded-[var(--radius-card)]" />
          </div>
        } @else {
          <z-card [padded]="false" class="overflow-hidden">
            <div
              z-card-header
              class="flex-row items-center justify-between gap-3 space-y-0 border-b border-[var(--border)] pb-4"
            >
              <div class="space-y-1">
                <h2 z-card-title>Meine Rechnungen</h2>
                <p z-card-description>Klicken Sie eine Rechnung an für Details und Zahlung</p>
              </div>
              <z-badge variant="secondary" class="tabular-nums">{{ invoices().length }}</z-badge>
            </div>

            @if (invoices().length === 0) {
              <div z-card-content class="pt-5">
                <z-empty
                  title="Keine Rechnungen vorhanden"
                  description="Sobald eine Abrechnung erstellt wird, erscheint sie hier."
                />
              </div>
            } @else {
              <div class="overflow-x-auto">
                <table z-table>
                  <thead z-table-header>
                    <tr z-table-row class="hover:bg-transparent">
                      <th z-table-head>Rechnung</th>
                      <th z-table-head>Status</th>
                      <th z-table-head class="text-right">Betrag</th>
                    </tr>
                  </thead>
                  <tbody z-table-body>
                    @for (inv of paginatedInvoices(); track inv.id) {
                      <tr
                        z-table-row
                        [attr.data-testid]="'invoice-row-' + inv.id"
                        class="cursor-pointer"
                        (click)="openInvoice(inv.id)"
                      >
                        <td z-table-cell>
                          <button
                            type="button"
                            (click)="openInvoice(inv.id); $event.stopPropagation()"
                            class="text-left text-[14px] font-semibold text-[var(--text)] tabular-nums hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--text)]/40 rounded-sm cursor-pointer"
                          >
                            {{ inv.invoiceNumber }}
                          </button>
                          <p class="mt-0.5 text-[12px] text-[var(--text-muted)]">
                            Erstellt {{ formatShortDate(inv.createdAt) }}
                            @if (inv.status === 'OPEN') {
                              · Fällig {{ formatShortDate(inv.dueDate) }}
                            }
                          </p>
                        </td>
                        <td z-table-cell>
                          <z-badge [variant]="statusBadgeVariant(inv.status)">
                            {{ statusLabel(inv.status) }}
                          </z-badge>
                        </td>
                        <td z-table-cell class="text-right whitespace-nowrap">
                          <p class="text-[15px] font-semibold text-[var(--text)] tabular-nums">
                            {{
                              inv.status === 'OPEN'
                                ? formatEur(inv.remainingCents)
                                : formatEur(inv.totalCents)
                            }}
                          </p>
                          @if (inv.status === 'OPEN' && inv.paidCents > 0) {
                            <p class="text-[12px] text-[var(--text-muted)] tabular-nums">
                              von {{ formatEur(inv.totalCents) }}
                            </p>
                          }
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
          </z-card>

          <z-pagination
            data-testid="account-invoices-pagination"
            [totalItems]="invoices().length"
            [pageSize]="invoicesPageSize"
            [(page)]="invoicesPage"
            itemLabel="Rechnungen"
          />
        }
      </section>

      <!-- Letzte Getränke (offene Strichliste) -->
      <section class="space-y-3">
        @if (loading() && entries().length === 0) {
          <z-skeleton class="h-32 w-full rounded-[var(--radius-card)]" />
        } @else {
          <z-card [padded]="false" class="overflow-hidden">
            <div
              z-card-header
              class="flex-row items-center justify-between gap-3 space-y-0 border-b border-[var(--border)] pb-4"
            >
              <div class="space-y-1">
                <h2 z-card-title>Offene Strichliste</h2>
                <p z-card-description>Unabgerechnete Buchungen seit dem letzten Lauf</p>
              </div>
              <z-badge variant="secondary" class="tabular-nums">{{ entries().length }}</z-badge>
            </div>

            @if (entries().length === 0) {
              <div z-card-content class="pt-5">
                <z-empty
                  title="Keine offenen Getränke"
                  description="Aktuell stehen keine unabgerechneten Getränke auf der Liste."
                />
              </div>
            } @else {
              <div class="overflow-x-auto">
                <table z-table>
                  <thead z-table-header>
                    <tr z-table-row class="hover:bg-transparent">
                      <th z-table-head>Getränk</th>
                      <th z-table-head class="hidden sm:table-cell">Datum</th>
                      <th z-table-head class="text-right">Betrag</th>
                    </tr>
                  </thead>
                  <tbody z-table-body>
                    @for (entry of paginatedEntries(); track entry.id) {
                      <tr z-table-row>
                        <td z-table-cell>
                          <div class="flex min-w-0 items-center gap-3">
                            <div
                              class="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text-muted)]"
                            >
                              <lucide-icon [img]="drinkIcon" [size]="15" />
                            </div>
                            <div class="min-w-0">
                              <p class="truncate text-[14px] font-medium text-[var(--text)]">
                                {{ entry.quantity }}× {{ entry.label }}
                              </p>
                              <p class="sm:hidden text-[12px] text-[var(--text-muted)]">
                                {{ formatDateTime(entry.createdAt) }}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td
                          z-table-cell
                          class="hidden sm:table-cell text-[13px] text-[var(--text-muted)] whitespace-nowrap"
                        >
                          {{ formatDateTime(entry.createdAt) }}
                        </td>
                        <td
                          z-table-cell
                          class="text-right text-[14px] font-semibold text-[var(--text)] tabular-nums whitespace-nowrap"
                        >
                          {{ formatEur(entry.totalCents) }}
                        </td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            }
          </z-card>

          <z-pagination
            data-testid="account-entries-pagination"
            [totalItems]="entries().length"
            [pageSize]="entriesPageSize"
            [(page)]="entriesPage"
            itemLabel="Einträge"
          />
        }
      </section>

      @if (passkeysEnabled()) {
        <app-passkey-manager />
      }
    </section>

    <!-- Invoice Detail Modal -->
    <z-dialog
      [(open)]="detailOpen"
      [title]="selectedInvoice()?.invoiceNumber ?? 'Rechnungsdetails'"
      class="sm:max-w-lg"
    >
      @if (detailLoading()) {
        <div class="space-y-3 py-2">
          <z-skeleton class="h-16 w-full" />
          <z-skeleton class="h-24 w-full" />
          <z-skeleton class="h-12 w-full" />
        </div>
      } @else if (selectedInvoice(); as inv) {
        <div class="space-y-5">
          <div class="flex items-center justify-between gap-3">
            <div class="flex items-center gap-2">
              <z-badge [variant]="statusBadgeVariant(inv.status)">
                {{ statusLabel(inv.status) }}
              </z-badge>
              <span class="text-[13px] text-[var(--text-muted)]">
                Fällig am {{ formatShortDate(inv.dueDate) }}
              </span>
            </div>
            <span class="text-[20px] font-bold text-[var(--text)] tabular-nums">
              {{ formatEur(inv.remainingCents) }}
            </span>
          </div>

          <!-- Line items -->
          <div class="space-y-2">
            <h3 class="text-[13px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              Positionen
            </h3>
            @if (inv.lineItems.length === 0) {
              <p class="text-[14px] text-[var(--text-muted)]">Keine Positionen.</p>
            } @else {
              <div class="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)] bg-[var(--surface)]">
                @for (item of inv.lineItems; track item.label + '-' + item.unitPriceCents) {
                  <div class="flex items-center justify-between gap-3 px-3.5 py-2.5 text-[14px]">
                    <div class="min-w-0">
                      <span class="font-medium text-[var(--text)]">
                        {{ item.quantity }}× {{ item.label }}
                      </span>
                      <span class="ml-1.5 text-[12px] text-[var(--text-muted)] tabular-nums">
                        ({{ formatEur(item.unitPriceCents) }})
                      </span>
                    </div>
                    <span class="shrink-0 font-semibold text-[var(--text)] tabular-nums">
                      {{ formatEur(item.totalCents) }}
                    </span>
                  </div>
                }
              </div>
            }
          </div>

          <!-- Totals -->
          <div class="space-y-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]/60 p-3.5 text-[14px]">
            <div class="flex justify-between">
              <span class="text-[var(--text-muted)]">Gesamtbetrag</span>
              <span class="font-medium text-[var(--text)] tabular-nums">
                {{ formatEur(inv.totalCents) }}
              </span>
            </div>
            <div class="flex justify-between">
              <span class="text-[var(--text-muted)]">Bereits bezahlt</span>
              <span class="font-medium text-[var(--success)] tabular-nums">
                {{ formatEur(inv.paidCents) }}
              </span>
            </div>
            <z-separator class="my-1.5" />
            <div class="flex justify-between text-[15px] font-semibold">
              <span class="text-[var(--text)]">Offen</span>
              <span class="text-[var(--text)] tabular-nums">
                {{ formatEur(inv.remainingCents) }}
              </span>
            </div>
          </div>

          <!-- Recorded Payments -->
          @if (inv.payments.length > 0) {
            <div class="space-y-2">
              <h3 class="text-[13px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                Zahlungen
              </h3>
              <div class="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)]">
                @for (p of inv.payments; track p.id) {
                  <div class="flex items-center justify-between gap-3 px-3.5 py-2.5 text-[14px]">
                    <div>
                      <p class="font-medium text-[var(--text)]">{{ p.method }}</p>
                      <p class="text-[12px] text-[var(--text-muted)]">
                        {{ formatDateTime(p.createdAt) }}
                        @if (p.note) {
                          · {{ p.note }}
                        }
                      </p>
                    </div>
                    <span class="font-semibold text-[var(--success)] tabular-nums">
                      +{{ formatEur(p.amountCents) }}
                    </span>
                  </div>
                }
              </div>
            </div>
          }

          <!-- Payment Actions for OPEN invoice -->
          @if (inv.status === 'OPEN' && inv.remainingCents > 0) {
            <div class="space-y-3 border-t border-[var(--border)] pt-4">
              @if (safePaypalUrl(); as paypalHref) {
                <a
                  z-button
                  variant="default"
                  class="w-full"
                  data-testid="paypal-link"
                  [href]="paypalHref"
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Mit PayPal.me bezahlen
                  <lucide-icon [img]="externalLinkIcon" [size]="16" />
                </a>
              }

              @if (inv.iban) {
                <div class="rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]/60 p-3.5">
                  <div class="flex items-center justify-between gap-3">
                    <div class="min-w-0">
                      <p class="text-[12px] font-medium text-[var(--text-muted)]">Überweisung</p>
                      <p class="truncate font-mono text-[14px] font-semibold text-[var(--text)]">
                        {{ inv.iban }}
                      </p>
                      @if (inv.accountHolder) {
                        <p class="text-[12px] text-[var(--text-muted)]">{{ inv.accountHolder }}</p>
                      }
                    </div>
                    <button
                      z-button
                      variant="secondary"
                      size="sm"
                      type="button"
                      data-testid="copy-iban-btn"
                      (click)="copyIban(inv.iban)"
                    >
                      <lucide-icon [img]="ibanCopied() ? checkIcon : copyIcon" [size]="15" />
                      {{ ibanCopied() ? 'Kopiert' : 'IBAN kopieren' }}
                    </button>
                  </div>
                </div>
              }
            </div>
          }
        </div>
      }
    </z-dialog>
  `,
})
export class AccountComponent implements OnInit {
  private readonly auth = inject(AuthService);
  protected readonly passkeysEnabled = this.auth.passkeyLoginEnabled;
  private readonly billing = inject(BillingService);
  private readonly toast = inject(ToastService);
  private readonly logger = inject(LoggerService);

  protected readonly walletIcon = Wallet;
  protected readonly drinkIcon = CupSoda;
  protected readonly refreshIcon = RefreshCw;
  protected readonly copyIcon = Copy;
  protected readonly checkIcon = Check;
  protected readonly externalLinkIcon = ExternalLink;

  protected readonly invoicesPageSize = 6;
  protected readonly entriesPageSize = 8;

  protected readonly invoicesPage = signal(1);
  protected readonly entriesPage = signal(1);

  protected readonly balance = signal<BalanceDto | null>(null);
  protected readonly invoices = signal<InvoiceSummaryDto[]>([]);
  protected readonly entries = signal<DrinkEntryDto[]>([]);
  protected readonly loading = signal(false);
  protected readonly errorMessage = signal<string | null>(null);

  protected readonly detailOpen = signal(false);
  protected readonly detailLoading = signal(false);
  protected readonly selectedInvoice = signal<InvoiceDetailDto | null>(null);
  protected readonly ibanCopied = signal(false);

  protected readonly paginatedInvoices = computed(() =>
    slicePage(this.invoices(), this.invoicesPage(), this.invoicesPageSize),
  );

  protected readonly paginatedEntries = computed(() =>
    slicePage(this.entries(), this.entriesPage(), this.entriesPageSize),
  );

  protected readonly safePaypalUrl = computed<string | null>(() => {
    const url = this.selectedInvoice()?.paypalUrl;
    if (!url || !isSafePaypalUrl(url)) {
      return null;
    }
    return url.trim();
  });

  protected readonly formatEur = formatEur;
  protected readonly formatShortDate = formatShortDate;
  protected readonly formatDateTime = formatDateTime;

  ngOnInit(): void {
    void this.loadAll();
  }

  async loadAll(): Promise<void> {
    const userId = this.auth.currentUser()?.id;
    this.loading.set(true);
    this.errorMessage.set(null);

    try {
      const [bal, invs, ents] = await Promise.all([
        firstValueFrom(this.billing.getMyBalance()),
        firstValueFrom(this.billing.listInvoices(userId !== undefined ? { userId } : undefined)),
        userId !== undefined
          ? firstValueFrom(this.billing.listMyEntries(userId))
          : Promise.resolve<DrinkEntryDto[]>([]),
      ]);
      this.balance.set(bal);
      this.invoices.set(invs);
      this.entries.set(ents);
    } catch (err) {
      this.logger.warn('account', 'load_failed', { err });
      this.errorMessage.set(
        extractHttpErrorMessage(err, 'Kontodaten konnten nicht geladen werden.'),
      );
    } finally {
      this.loading.set(false);
    }
  }

  async openInvoice(invoiceId: number): Promise<void> {
    this.ibanCopied.set(false);
    this.selectedInvoice.set(null);
    this.detailOpen.set(true);
    this.detailLoading.set(true);

    try {
      const detail = await firstValueFrom(this.billing.getInvoice(invoiceId));
      this.selectedInvoice.set(detail);
    } catch (err) {
      this.logger.warn('account', 'invoice_detail_failed', { invoiceId, err });
      this.detailOpen.set(false);
      this.toast.error(extractHttpErrorMessage(err, 'Rechnung konnte nicht geladen werden.'));
    } finally {
      this.detailLoading.set(false);
    }
  }

  async copyIban(iban: string): Promise<void> {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(iban);
      } else {
        throw new Error('Clipboard API unavailable');
      }
      this.ibanCopied.set(true);
      this.toast.success('IBAN in die Zwischenablage kopiert.');
      setTimeout(() => this.ibanCopied.set(false), 2500);
    } catch (err) {
      this.logger.warn('account', 'copy_iban_failed', { err });
      this.toast.error('IBAN konnte nicht kopiert werden.');
    }
  }

  protected statusLabel(status: InvoiceStatus): string {
    switch (status) {
      case 'OPEN':
        return 'Offen';
      case 'PAID':
        return 'Bezahlt';
      case 'VOID':
        return 'Storniert';
    }
  }

  protected statusBadgeVariant(status: InvoiceStatus): ZBadgeVariants['variant'] {
    switch (status) {
      case 'OPEN':
        return 'warning';
      case 'PAID':
        return 'success';
      case 'VOID':
        return 'secondary';
    }
  }
}

function slicePage<T>(items: readonly T[], page: number, pageSize: number): T[] {
  const totalPages = Math.max(1, Math.ceil(items.length / pageSize));
  const clampedPage = Math.min(Math.max(1, Math.floor(page)), totalPages);
  const start = (clampedPage - 1) * pageSize;
  return items.slice(start, start + pageSize);
}
