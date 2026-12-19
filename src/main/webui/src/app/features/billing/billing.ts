import {
  Component,
  computed,
  type ElementRef,
  effect,
  inject,
  type OnInit,
  signal,
  viewChild,
} from '@angular/core';
import {
  Ban,
  CreditCard,
  LucideAngularModule,
  Mail,
  Receipt,
  RefreshCw,
  Search,
  Send,
  Trash2,
  X,
} from 'lucide-angular';
import { firstValueFrom } from 'rxjs';
import type { UserDto } from '../../core/api.models';
import {
  type BalanceDto,
  BillingService,
  centsToInputString,
  type EmailOutboxDto,
  extractHttpErrorMessage,
  formatDateTime,
  formatEur,
  formatShortDate,
  type InvoiceDetailDto,
  type InvoiceEmailStatus,
  type InvoiceStatus,
  type InvoiceSummaryDto,
  type OutboxStatus,
  PAYMENT_METHODS,
  parseEurToCents,
} from '../../core/billing.service';
import { LoggerService } from '../../core/logger.service';
import { ToastService } from '../../core/toast.service';
import { UserService } from '../../core/user.service';
import {
  ZAlertComponent,
  ZAvatarComponent,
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
  ZInputDirective,
  ZPaginationComponent,
  ZSelectDirective,
  ZSeparatorComponent,
  ZSkeletonComponent,
  type ZTabItem,
  ZTableBodyDirective,
  ZTableCellDirective,
  ZTableDirective,
  ZTableHeadDirective,
  ZTableHeaderDirective,
  ZTableRowDirective,
  ZTabsComponent,
} from '../../shared/components';

type InvoiceFilter = 'ALL' | InvoiceStatus;

interface EnrichedBalance {
  balance: BalanceDto;
  displayName: string;
  email: string | null;
  avatarColor: string | null;
}

@Component({
  selector: 'app-billing',
  standalone: true,
  imports: [
    LucideAngularModule,
    ZAlertComponent,
    ZAvatarComponent,
    ZBadgeComponent,
    ZButtonComponent,
    ZCardComponent,
    ZCardContentDirective,
    ZCardDescriptionDirective,
    ZCardHeaderDirective,
    ZCardTitleDirective,
    ZDialogComponent,
    ZEmptyComponent,
    ZInputDirective,
    ZPaginationComponent,
    ZSelectDirective,
    ZSeparatorComponent,
    ZSkeletonComponent,
    ZTableBodyDirective,
    ZTableCellDirective,
    ZTableDirective,
    ZTableHeadDirective,
    ZTableHeaderDirective,
    ZTableRowDirective,
    ZTabsComponent,
  ],
  template: `
    <section class="mx-auto max-w-3xl space-y-6">
      <header class="flex items-end justify-between gap-4">
        <div>
          <h1 class="text-[28px] font-bold tracking-tight text-[var(--text)]">Abrechnung</h1>
          <p class="mt-0.5 text-[14px] text-[var(--text-muted)]">
            Salden, Rechnungen, Zahlungen und E-Mail-Postfach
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

      <z-tabs [items]="tabs" [(value)]="activeTab" />

      @if (errorMessage()) {
        <z-alert variant="destructive" title="Daten konnten nicht geladen werden">
          <div class="mt-1 flex flex-wrap items-center justify-between gap-3">
            <span>{{ errorMessage() }}</span>
            <button z-button variant="outline" size="sm" type="button" (click)="loadAll()">
              Erneut laden
            </button>
          </div>
        </z-alert>
      }

      <!-- TAB 1: SALDEN -->
      @if (activeTab() === 'balances') {
        <div class="space-y-5">
          <z-card [padded]="false">
            <div z-card-header class="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div class="space-y-1">
                <h2 z-card-title>Offene Beträge</h2>
                <p z-card-description>
                  Gesamtübersicht aller unabgerechneten Buchungen und offenen Rechnungen
                </p>
              </div>
              <div class="flex flex-col items-stretch sm:items-end gap-1.5">
                <button
                  z-button
                  variant="default"
                  type="button"
                  data-testid="open-run-invoices-btn"
                  [disabled]="totalPositiveOpenEntriesCents() <= 0 || runningInvoices()"
                  (click)="openRunDialog()"
                >
                  <lucide-icon [img]="receiptIcon" [size]="17" />
                  Rechnungen erstellen
                </button>
                @if (totalPositiveOpenEntriesCents() <= 0) {
                  <p
                    data-testid="no-positive-entries-hint"
                    class="text-[12px] text-[var(--text-muted)] text-center sm:text-right"
                  >
                    Keine positiven offenen Posten zum Abrechnen
                  </p>
                }
              </div>
            </div>
            <div z-card-content>
              <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div class="rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]/60 p-3.5">
                  <p class="text-[12px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
                    Unabgerechnet
                  </p>
                  <p class="mt-1 text-[24px] font-bold text-[var(--text)] tabular-nums">
                    {{ formatEur(totalOpenEntriesCents()) }}
                  </p>
                </div>
                <div class="rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]/60 p-3.5">
                  <p class="text-[12px] font-medium uppercase tracking-wide text-[var(--text-muted)]">
                    Offene Rechnungen
                  </p>
                  <p class="mt-1 text-[24px] font-bold text-[var(--text)] tabular-nums">
                    {{ formatEur(totalOpenInvoicesCents()) }}
                  </p>
                </div>
              </div>
            </div>
          </z-card>

          @if (loading() && enrichedBalances().length === 0) {
            <div class="space-y-2.5">
              <z-skeleton class="h-[72px] w-full rounded-[var(--radius-card)]" />
              <z-skeleton class="h-[72px] w-full rounded-[var(--radius-card)]" />
            </div>
          } @else if (enrichedBalances().length === 0) {
            <z-empty
              title="Keine Salden gefunden"
              description="Sobald Mitglieder Buchungen oder Rechnungen haben, erscheinen die Salden hier."
            />
          } @else {
            <div class="space-y-2">
              <div class="relative">
                <span
                  aria-hidden="true"
                  class="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 inline-flex text-[var(--text-muted)]"
                >
                  <lucide-icon [img]="searchIcon" [size]="16" />
                </span>
                <input
                  z-input
                  type="search"
                  data-testid="balance-search-input"
                  aria-label="Mitglied suchen"
                  placeholder="Mitglied suchen…"
                  class="pl-10 pr-10"
                  [value]="balanceSearch()"
                  (input)="setBalanceSearch($any($event.target).value)"
                />
                @if (balanceSearch().length > 0) {
                  <button
                    type="button"
                    data-testid="balance-search-clear"
                    aria-label="Suche löschen"
                    (click)="setBalanceSearch('')"
                    class="absolute right-2 top-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)] cursor-pointer"
                  >
                    <lucide-icon [img]="clearIcon" [size]="15" />
                  </button>
                }
              </div>
              @if (balanceSearch().trim().length > 0) {
                <p
                  data-testid="balance-search-count"
                  class="px-1 text-[12px] text-[var(--text-muted)] tabular-nums"
                >
                  {{ filteredBalances().length }} von {{ enrichedBalances().length }} Mitgliedern
                </p>
              }
            </div>

            @if (filteredBalances().length === 0) {
              <z-empty
                [title]="'Keine Mitglieder für „' + balanceSearch().trim() + '“ gefunden'"
                description="Versuchen Sie einen anderen Suchbegriff oder setzen Sie die Suche zurück."
              >
                <button
                  z-button
                  variant="outline"
                  size="sm"
                  type="button"
                  (click)="setBalanceSearch('')"
                >
                  Suche zurücksetzen
                </button>
              </z-empty>
            } @else {
              <div>
                <z-card [padded]="false" class="overflow-hidden">
                  <div class="overflow-x-auto">
                    <table z-table>
                      <thead z-table-header>
                        <tr z-table-row class="hover:bg-transparent">
                          <th z-table-head>Mitglied</th>
                          <th z-table-head class="hidden sm:table-cell text-right">Strichliste</th>
                          <th z-table-head class="hidden sm:table-cell text-right">Rechnungen</th>
                          <th z-table-head class="text-right">Gesamt</th>
                        </tr>
                      </thead>
                      <tbody z-table-body>
                        @for (row of paginatedBalances(); track row.balance.userId) {
                          <tr z-table-row>
                            <td z-table-cell>
                              <div class="flex min-w-0 items-center gap-3">
                                <z-avatar [name]="row.displayName" [color]="row.avatarColor" size="md" />
                                <div class="min-w-0">
                                  <p class="truncate text-[14px] font-semibold text-[var(--text)]">
                                    {{ row.displayName }}
                                  </p>
                                  <p class="sm:hidden text-[12px] text-[var(--text-muted)] tabular-nums">
                                    Strichliste: {{ formatEur(row.balance.openEntriesCents) }}
                                    · Rechnungen: {{ formatEur(row.balance.openInvoicesCents) }}
                                  </p>
                                </div>
                              </div>
                            </td>
                            <td
                              z-table-cell
                              class="hidden sm:table-cell text-right text-[13px] text-[var(--text-muted)] tabular-nums whitespace-nowrap"
                            >
                              {{ formatEur(row.balance.openEntriesCents) }}
                            </td>
                            <td
                              z-table-cell
                              class="hidden sm:table-cell text-right text-[13px] text-[var(--text-muted)] tabular-nums whitespace-nowrap"
                            >
                              {{ formatEur(row.balance.openInvoicesCents) }}
                            </td>
                            <td z-table-cell class="text-right whitespace-nowrap">
                              <p
                                class="text-[15px] font-bold tabular-nums"
                                [class.text-[var(--text)]]="row.balance.totalDueCents > 0"
                                [class.text-[var(--text-muted)]]="row.balance.totalDueCents === 0"
                              >
                                {{ formatEur(row.balance.totalDueCents) }}
                              </p>
                              @if (row.balance.openEntriesCount > 0) {
                                <p class="text-[12px] text-[var(--warning)] tabular-nums">
                                  {{ row.balance.openEntriesCount }} offen
                                </p>
                              }
                            </td>
                          </tr>
                        }
                      </tbody>
                    </table>
                  </div>
                </z-card>

                <z-pagination
                  data-testid="balances-pagination"
                  [totalItems]="filteredBalances().length"
                  [pageSize]="balancesPageSize"
                  [(page)]="balancesPage"
                  itemLabel="Einträge"
                />
              </div>
            }
          }
        </div>
      }

      <!-- TAB 2: RECHNUNGEN -->
      @if (activeTab() === 'invoices') {
        <div class="space-y-5">
          <div
            data-testid="invoice-filter-strip"
            class="flex flex-nowrap gap-2 overflow-x-auto scrollbar-none pb-0.5"
          >
            @for (filter of invoiceFilters; track filter.value) {
              <button
                type="button"
                (click)="setInvoiceFilter(filter.value)"
                class="shrink-0 min-h-[34px] rounded-full px-3.5 py-1 text-[13px] font-medium transition-colors cursor-pointer"
                [class]="
                  invoiceFilter() === filter.value
                    ? 'bg-[var(--accent)] text-[var(--accent-foreground)] shadow-xs'
                    : 'bg-[var(--surface)] border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]'
                "
              >
                {{ filter.label }}
              </button>
            }
          </div>

          @if (filteredInvoices().length === 0) {
            <z-empty
              title="Keine Rechnungen in dieser Ansicht"
              description="Wählen Sie einen anderen Filter oder erstellen Sie neue Rechnungen unter Salden."
            />
          } @else {
            <div>
              <z-card [padded]="false" class="overflow-hidden">
                <div class="overflow-x-auto">
                  <table z-table>
                    <thead z-table-header>
                      <tr z-table-row class="hover:bg-transparent">
                        <th z-table-head>Rechnung</th>
                        <th z-table-head class="hidden sm:table-cell">Mitglied</th>
                        <th z-table-head>Status</th>
                        <th z-table-head class="text-right">Betrag</th>
                      </tr>
                    </thead>
                    <tbody z-table-body>
                      @for (inv of paginatedInvoices(); track inv.id) {
                        <tr
                          z-table-row
                          [attr.data-testid]="'billing-invoice-row-' + inv.id"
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
                            <p class="sm:hidden mt-0.5 truncate text-[12px] text-[var(--text-muted)]">
                              {{ inv.userDisplayName }} · {{ formatShortDate(inv.createdAt) }}
                            </p>
                          </td>
                          <td z-table-cell class="hidden sm:table-cell">
                            <p class="truncate text-[14px] font-medium text-[var(--text)]">
                              {{ inv.userDisplayName }}
                            </p>
                            <p class="text-[12px] text-[var(--text-muted)] tabular-nums">
                              {{ formatShortDate(inv.createdAt) }}
                            </p>
                          </td>
                          <td z-table-cell>
                            <div class="flex flex-wrap items-center gap-1.5">
                              <z-badge [variant]="statusBadgeVariant(inv.status)">
                                {{ statusLabel(inv.status) }}
                              </z-badge>
                              <z-badge [variant]="emailBadgeVariant(inv.emailStatus)">
                                {{ emailStatusLabel(inv.emailStatus) }}
                              </z-badge>
                            </div>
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
                                bezahlt {{ formatEur(inv.paidCents) }}
                              </p>
                            }
                          </td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              </z-card>

              <z-pagination
                data-testid="invoices-pagination"
                [totalItems]="filteredInvoices().length"
                [pageSize]="invoicesPageSize"
                [(page)]="invoicesPage"
                itemLabel="Rechnungen"
              />
            </div>
          }
        </div>
      }

      <!-- TAB 3: POSTFACH -->
      @if (activeTab() === 'outbox') {
        <div class="space-y-5">
          @if (outbox().length === 0) {
            <z-empty
              title="Postfach ist leer"
              description="Gesendete Rechnungs-E-Mails erscheinen hier zur Vorschau."
            />
          } @else {
            <div>
              <z-card [padded]="false" class="overflow-hidden">
                <div class="overflow-x-auto">
                  <table z-table>
                    <thead z-table-header>
                      <tr z-table-row class="hover:bg-transparent">
                        <th z-table-head>E-Mail</th>
                        <th z-table-head class="text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody z-table-body>
                      @for (item of paginatedOutbox(); track item.id) {
                        <tr
                          z-table-row
                          [attr.data-testid]="'outbox-row-' + item.id"
                          class="cursor-pointer"
                          (click)="openOutboxPreview(item)"
                        >
                          <td z-table-cell>
                            <div class="flex min-w-0 items-center gap-3">
                              <div
                                class="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text-muted)]"
                              >
                                <lucide-icon [img]="mailIcon" [size]="16" />
                              </div>
                              <div class="min-w-0">
                                <button
                                  type="button"
                                  (click)="openOutboxPreview(item); $event.stopPropagation()"
                                  class="block max-w-full truncate text-left text-[14px] font-semibold text-[var(--text)] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--text)]/40 rounded-sm cursor-pointer"
                                >
                                  {{ item.subject }}
                                </button>
                                <p class="truncate text-[12px] text-[var(--text-muted)]">
                                  {{ item.recipientEmail }} · {{ formatDateTime(item.createdAt) }}
                                </p>
                              </div>
                            </div>
                          </td>
                          <td z-table-cell class="text-right whitespace-nowrap">
                            <z-badge [variant]="outboxBadgeVariant(item.status)">
                              {{ outboxStatusLabel(item.status) }}
                            </z-badge>
                          </td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              </z-card>

              <z-pagination
                data-testid="outbox-pagination"
                [totalItems]="outbox().length"
                [pageSize]="outboxPageSize"
                [(page)]="outboxPage"
                itemLabel="E-Mails"
              />
            </div>
          }
        </div>
      }
    </section>

    <!-- Confirm Invoice Run Dialog -->
    <z-dialog [(open)]="runDialogOpen" title="Rechnungen erstellen">
      <div class="space-y-5">
        <p class="text-[14px] leading-relaxed text-[var(--text-muted)]">
          Für alle Mitglieder mit offenen, unabgerechneten Getränken
          ({{ formatEur(totalOpenEntriesCents()) }}) werden neue Rechnungen erstellt.
        </p>
        <div class="space-y-2">
          <label for="run-note" class="block text-[13px] font-medium text-[var(--text)]">
            Optionale Notiz
          </label>
          <input
            id="run-note"
            z-input
            type="text"
            maxlength="500"
            placeholder="z. B. Abrechnung April 2026"
            [value]="runNote()"
            (input)="runNote.set($any($event.target).value)"
          />
        </div>
        <div class="flex justify-end gap-3 pt-2">
          <button z-button variant="secondary" type="button" (click)="runDialogOpen.set(false)">
            Abbrechen
          </button>
          <button
            z-button
            variant="default"
            type="button"
            data-testid="confirm-run-invoices-btn"
            [disabled]="runningInvoices()"
            (click)="confirmRunInvoices()"
          >
            {{ runningInvoices() ? 'Erstelle…' : 'Jetzt erstellen' }}
          </button>
        </div>
      </div>
    </z-dialog>

    <!-- Invoice Detail & Payment Dialog -->
    <z-dialog
      [(open)]="detailOpen"
      [title]="selectedInvoice()?.invoiceNumber ?? 'Rechnung'"
      class="sm:max-w-lg"
    >
      @if (detailLoading()) {
        <div class="space-y-3 py-2">
          <z-skeleton class="h-14 w-full" />
          <z-skeleton class="h-24 w-full" />
          <z-skeleton class="h-28 w-full" />
        </div>
      } @else if (selectedInvoice(); as inv) {
        <div class="space-y-5">
          <div class="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p class="text-[15px] font-semibold text-[var(--text)]">{{ inv.userDisplayName }}</p>
              <p class="text-[12px] text-[var(--text-muted)]">
                {{ inv.userEmail ?? 'Keine E-Mail' }} · Fällig {{ formatShortDate(inv.dueDate) }}
              </p>
              <div class="mt-2 flex flex-wrap gap-1.5">
                <z-badge [variant]="statusBadgeVariant(inv.status)">
                  {{ statusLabel(inv.status) }}
                </z-badge>
                <z-badge [variant]="emailBadgeVariant(inv.emailStatus)">
                  {{ emailStatusLabel(inv.emailStatus) }}
                </z-badge>
              </div>
            </div>
            <div class="text-right">
              <p class="text-[12px] text-[var(--text-muted)]">Offen</p>
              <p class="text-[22px] font-bold text-[var(--text)] tabular-nums">
                {{ formatEur(inv.remainingCents) }}
              </p>
            </div>
          </div>

          <!-- Line items -->
          <div class="space-y-2">
            <h3 class="text-[13px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              Positionen
            </h3>
            <div class="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)] bg-[var(--surface)]">
              @for (item of inv.lineItems; track item.label + '-' + item.unitPriceCents) {
                <div class="flex items-center justify-between gap-3 px-3.5 py-2.5 text-[14px]">
                  <span class="font-medium text-[var(--text)]">
                    {{ item.quantity }}× {{ item.label }}
                  </span>
                  <span class="shrink-0 font-semibold text-[var(--text)] tabular-nums">
                    {{ formatEur(item.totalCents) }}
                  </span>
                </div>
              }
            </div>
          </div>

          <!-- Payments list -->
          <div class="space-y-2">
            <div class="flex items-center justify-between">
              <h3 class="text-[13px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                Zahlungen
              </h3>
              <span class="text-[12px] text-[var(--text-muted)] tabular-nums">
                {{ formatEur(inv.paidCents) }} / {{ formatEur(inv.totalCents) }}
              </span>
            </div>
            @if (inv.payments.length === 0) {
              <p class="text-[13px] text-[var(--text-muted)]">Noch keine Zahlungen gebucht.</p>
            } @else {
              <div class="divide-y divide-[var(--border)] rounded-lg border border-[var(--border)]">
                @for (p of inv.payments; track p.id) {
                  <div class="flex items-center justify-between gap-3 px-3.5 py-2.5 text-[14px]">
                    <div class="min-w-0">
                      <p class="font-medium text-[var(--text)]">
                        {{ p.method }}
                        @if (p.note) {
                          <span class="font-normal text-[var(--text-muted)]">· {{ p.note }}</span>
                        }
                      </p>
                      <p class="text-[12px] text-[var(--text-muted)]">
                        {{ formatDateTime(p.createdAt) }}
                      </p>
                    </div>
                    <div class="flex shrink-0 items-center gap-2">
                      <span class="font-semibold text-[var(--success)] tabular-nums">
                        +{{ formatEur(p.amountCents) }}
                      </span>
                      <button
                        z-button
                        variant="ghost"
                        size="icon"
                        type="button"
                        class="h-8 w-8 min-h-0 min-w-0 text-[var(--danger)]"
                        aria-label="Zahlung löschen"
                        [disabled]="actionBusy()"
                        (click)="deletePayment(inv.id, p.id)"
                      >
                        <lucide-icon [img]="trashIcon" [size]="15" />
                      </button>
                    </div>
                  </div>
                }
              </div>
            }
          </div>

          <!-- Inline Record Payment Form -->
          @if (inv.status === 'OPEN' && inv.remainingCents > 0) {
            <div class="space-y-4 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)]/60 p-4">
              <div class="flex items-center gap-2 text-[14px] font-semibold text-[var(--text)]">
                <lucide-icon [img]="cardIcon" [size]="16" />
                Zahlung buchen
              </div>

              <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div class="space-y-1.5">
                  <label for="pay-amount" class="block text-[13px] font-medium text-[var(--text)]">
                    Betrag (€)
                  </label>
                  <input
                    id="pay-amount"
                    z-input
                    type="text"
                    inputmode="decimal"
                    data-testid="payment-amount-input"
                    placeholder="z. B. 5,00"
                    [value]="paymentAmountInput()"
                    (input)="onPaymentAmountInput($any($event.target).value)"
                  />
                </div>
                <div class="space-y-1.5">
                  <label for="pay-method" class="block text-[13px] font-medium text-[var(--text)]">
                    Methode
                  </label>
                  <select
                    id="pay-method"
                    z-select
                    [value]="paymentMethod()"
                    (change)="paymentMethod.set($any($event.target).value)"
                  >
                    @for (method of paymentMethods; track method) {
                      <option [value]="method">{{ method }}</option>
                    }
                  </select>
                </div>
              </div>

              <input
                z-input
                type="text"
                maxlength="500"
                placeholder="Optionale Notiz (z. B. Referenz)"
                [value]="paymentNote()"
                (input)="paymentNote.set($any($event.target).value)"
              />

              @if (paymentError()) {
                <z-alert variant="destructive">{{ paymentError() }}</z-alert>
              }

              <button
                z-button
                variant="default"
                type="button"
                class="w-full"
                data-testid="payment-submit-btn"
                [disabled]="actionBusy()"
                (click)="submitPayment(inv)"
              >
                Zahlung speichern
              </button>
            </div>
          }

          <z-separator />

          <!-- Email & Void Actions -->
          <div class="space-y-2.5 pt-1">
            <div class="flex flex-wrap gap-3">
              @if (inv.status !== 'VOID') {
                <button
                  z-button
                  variant="secondary"
                  type="button"
                  class="flex-1"
                  [disabled]="actionBusy()"
                  (click)="sendEmail(inv.id)"
                >
                  <lucide-icon [img]="sendIcon" [size]="16" />
                  {{ inv.emailStatus === 'NOT_SENT' ? 'E-Mail senden' : 'E-Mail erneut senden' }}
                </button>
              }

              @if (inv.status !== 'VOID') {
                <button
                  z-button
                  variant="destructive"
                  type="button"
                  [disabled]="actionBusy() || inv.payments.length > 0"
                  (click)="voidInvoice(inv.id)"
                >
                  <lucide-icon [img]="banIcon" [size]="16" />
                  Stornieren
                </button>
              }
            </div>
            @if (inv.status !== 'VOID' && inv.payments.length > 0) {
              <p class="text-[12px] text-[var(--text-muted)]">
                Rechnung mit gebuchten Zahlungen kann nicht storniert werden. Zuerst Zahlungen löschen.
              </p>
            }
          </div>
        </div>
      }
    </z-dialog>

    <!-- Sandboxed Outbox HTML Preview Dialog -->
    <z-dialog
      [(open)]="outboxPreviewOpen"
      [title]="selectedOutbox()?.subject ?? 'E-Mail-Vorschau'"
      class="sm:max-w-2xl"
    >
      @if (selectedOutbox(); as email) {
        <div class="space-y-4">
          <div class="flex flex-wrap items-center justify-between gap-2 text-[13px] text-[var(--text-muted)]">
            <span>An: <strong class="text-[var(--text)]">{{ email.recipientEmail }}</strong></span>
            <z-badge [variant]="outboxBadgeVariant(email.status)">
              {{ outboxStatusLabel(email.status) }}
            </z-badge>
          </div>
          @if (email.errorMessage) {
            <z-alert variant="destructive">{{ email.errorMessage }}</z-alert>
          }

          <z-tabs
            data-testid="outbox-preview-tabs"
            [items]="outboxPreviewTabs"
            [(value)]="outboxPreviewMode"
          />

          @if (outboxPreviewMode() === 'html') {
            <iframe
              #outboxPreviewIframe
              sandbox=""
              data-testid="outbox-preview-iframe"
              title="E-Mail-Vorschau"
              class="h-[500px] max-h-[62vh] w-full rounded-lg border border-[var(--border)] bg-[#f4f4f5]"
            ></iframe>
          } @else {
            <pre
              data-testid="outbox-preview-text"
              class="whitespace-pre-wrap break-words rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] p-4 font-mono text-[13px] leading-relaxed text-[var(--text)]"
            >{{ email.textBody }}</pre>
          }
        </div>
      }
    </z-dialog>
  `,
})
export class BillingComponent implements OnInit {
  private readonly billing = inject(BillingService);
  private readonly userService = inject(UserService);
  private readonly toast = inject(ToastService);
  private readonly logger = inject(LoggerService);

  private readonly outboxPreviewIframe =
    viewChild<ElementRef<HTMLIFrameElement>>('outboxPreviewIframe');

  protected readonly refreshIcon = RefreshCw;
  protected readonly searchIcon = Search;
  protected readonly clearIcon = X;
  protected readonly receiptIcon = Receipt;
  protected readonly mailIcon = Mail;
  protected readonly sendIcon = Send;
  protected readonly banIcon = Ban;
  protected readonly trashIcon = Trash2;
  protected readonly cardIcon = CreditCard;

  protected readonly tabs: ZTabItem[] = [
    { value: 'balances', label: 'Salden' },
    { value: 'invoices', label: 'Rechnungen' },
    { value: 'outbox', label: 'Postfach' },
  ];
  protected readonly outboxPreviewTabs: ZTabItem[] = [
    { value: 'html', label: 'Vorschau' },
    { value: 'text', label: 'Nur Text' },
  ];
  protected readonly invoiceFilters: { value: InvoiceFilter; label: string }[] = [
    { value: 'ALL', label: 'Alle' },
    { value: 'OPEN', label: 'Offen' },
    { value: 'PAID', label: 'Bezahlt' },
    { value: 'VOID', label: 'Storniert' },
  ];
  protected readonly paymentMethods = PAYMENT_METHODS;

  protected readonly balancesPageSize = 10;
  protected readonly invoicesPageSize = 10;
  protected readonly outboxPageSize = 10;

  protected readonly activeTab = signal('balances');
  protected readonly balanceSearch = signal('');
  protected readonly invoiceFilter = signal<InvoiceFilter>('ALL');

  protected readonly balancesPage = signal(1);
  protected readonly invoicesPage = signal(1);
  protected readonly outboxPage = signal(1);

  protected readonly balances = signal<BalanceDto[]>([]);
  protected readonly users = signal<UserDto[]>([]);
  protected readonly invoices = signal<InvoiceSummaryDto[]>([]);
  protected readonly outbox = signal<EmailOutboxDto[]>([]);
  protected readonly loading = signal(false);
  protected readonly errorMessage = signal<string | null>(null);

  protected readonly runDialogOpen = signal(false);
  protected readonly runNote = signal('');
  protected readonly runningInvoices = signal(false);

  protected readonly detailOpen = signal(false);
  protected readonly detailLoading = signal(false);
  protected readonly selectedInvoice = signal<InvoiceDetailDto | null>(null);
  protected readonly actionBusy = signal(false);

  protected readonly paymentAmountInput = signal('');
  protected readonly paymentMethod = signal<string>(PAYMENT_METHODS[0]);
  protected readonly paymentNote = signal('');
  protected readonly paymentError = signal<string | null>(null);

  protected readonly outboxPreviewOpen = signal(false);
  protected readonly selectedOutbox = signal<EmailOutboxDto | null>(null);
  protected readonly outboxPreviewMode = signal<string>('html');

  protected readonly formatEur = formatEur;
  protected readonly formatShortDate = formatShortDate;
  protected readonly formatDateTime = formatDateTime;

  protected readonly enrichedBalances = computed<EnrichedBalance[]>(() => {
    const userMap = new Map(this.users().map((u) => [u.id, u]));
    return this.balances()
      .map((balance) => {
        const user = userMap.get(balance.userId);
        return {
          balance,
          displayName: user?.displayName ?? `Mitglied #${balance.userId}`,
          email: user?.email ?? null,
          avatarColor: user?.avatarColor ?? null,
        };
      })
      .sort((a, b) => b.balance.totalDueCents - a.balance.totalDueCents);
  });

  protected readonly filteredBalances = computed(() => {
    const query = this.balanceSearch().trim().toLowerCase();
    if (!query) {
      return this.enrichedBalances();
    }
    return this.enrichedBalances().filter((row) => row.displayName.toLowerCase().includes(query));
  });

  protected readonly paginatedBalances = computed(() =>
    slicePage(this.filteredBalances(), this.balancesPage(), this.balancesPageSize),
  );

  protected readonly totalOpenEntriesCents = computed(() =>
    this.balances().reduce((sum, b) => sum + b.openEntriesCents, 0),
  );

  protected readonly totalPositiveOpenEntriesCents = computed(() =>
    this.balances().reduce((sum, b) => sum + Math.max(b.openEntriesCents, 0), 0),
  );

  protected readonly totalOpenInvoicesCents = computed(() =>
    this.balances().reduce((sum, b) => sum + b.openInvoicesCents, 0),
  );

  protected readonly filteredInvoices = computed(() => {
    const filter = this.invoiceFilter();
    if (filter === 'ALL') {
      return this.invoices();
    }
    return this.invoices().filter((inv) => inv.status === filter);
  });

  protected readonly paginatedInvoices = computed(() =>
    slicePage(this.filteredInvoices(), this.invoicesPage(), this.invoicesPageSize),
  );

  protected readonly paginatedOutbox = computed(() =>
    slicePage(this.outbox(), this.outboxPage(), this.outboxPageSize),
  );

  constructor() {
    effect(() => {
      const iframeRef = this.outboxPreviewIframe();
      const email = this.selectedOutbox();
      const isOpen = this.outboxPreviewOpen();
      const mode = this.outboxPreviewMode();
      if (!iframeRef || !email || !isOpen || mode !== 'html') {
        return;
      }
      // Safe because the iframe strictly enforces empty sandbox="", disabling scripts,
      // forms, popups, and same-origin access at the browser level without stripping email CSS.
      iframeRef.nativeElement.srcdoc = email.htmlBody ?? '';
    });
  }

  ngOnInit(): void {
    void this.loadAll();
  }

  protected setBalanceSearch(value: string): void {
    this.balanceSearch.set(value);
    this.balancesPage.set(1);
  }

  protected setInvoiceFilter(filter: InvoiceFilter): void {
    this.invoiceFilter.set(filter);
    this.invoicesPage.set(1);
  }

  async loadAll(): Promise<void> {
    this.loading.set(true);
    this.errorMessage.set(null);
    try {
      const [balances, users, invoices, outbox] = await Promise.all([
        firstValueFrom(this.billing.getAllBalances()),
        firstValueFrom(this.userService.listUsers()),
        firstValueFrom(this.billing.listInvoices()),
        firstValueFrom(this.billing.listOutbox(100)),
      ]);
      this.balances.set(balances);
      this.users.set(users);
      this.invoices.set(invoices);
      this.outbox.set(outbox);
    } catch (err) {
      this.logger.warn('billing', 'load_failed', { err });
      this.errorMessage.set(
        extractHttpErrorMessage(err, 'Abrechnungsdaten konnten nicht geladen werden.'),
      );
    } finally {
      this.loading.set(false);
    }
  }

  openRunDialog(): void {
    this.runNote.set('');
    this.runDialogOpen.set(true);
  }

  async confirmRunInvoices(): Promise<void> {
    this.runningInvoices.set(true);
    try {
      const note = this.runNote().trim();
      const result = await firstValueFrom(this.billing.runInvoices(note ? { note } : {}));
      this.runDialogOpen.set(false);
      this.toast.success(
        `${result.createdCount} ${result.createdCount === 1 ? 'Rechnung' : 'Rechnungen'} erstellt (${formatEur(result.totalCents)}).`,
      );
      await this.loadAll();
    } catch (err) {
      this.logger.warn('billing', 'run_invoices_failed', { err });
      this.toast.error(extractHttpErrorMessage(err, 'Rechnungslauf fehlgeschlagen.'));
    } finally {
      this.runningInvoices.set(false);
    }
  }

  async openInvoice(invoiceId: number): Promise<void> {
    this.selectedInvoice.set(null);
    this.paymentError.set(null);
    this.paymentNote.set('');
    this.detailOpen.set(true);
    this.detailLoading.set(true);

    try {
      const detail = await firstValueFrom(this.billing.getInvoice(invoiceId));
      this.applyInvoiceDetail(detail);
    } catch (err) {
      this.logger.warn('billing', 'get_invoice_failed', { invoiceId, err });
      this.detailOpen.set(false);
      this.toast.error(extractHttpErrorMessage(err, 'Rechnung konnte nicht geladen werden.'));
    } finally {
      this.detailLoading.set(false);
    }
  }

  onPaymentAmountInput(raw: string): void {
    this.paymentAmountInput.set(raw);
    this.paymentError.set(null);
  }

  async submitPayment(inv: InvoiceDetailDto): Promise<void> {
    this.paymentError.set(null);
    const maxEur = Math.max(1000, inv.remainingCents / 100);
    const cents = parseEurToCents(this.paymentAmountInput(), maxEur);
    if (cents === null) {
      this.paymentError.set('Bitte einen gültigen positiven Euro-Betrag eingeben.');
      return;
    }
    if (cents > inv.remainingCents) {
      this.paymentError.set(
        `Betrag übersteigt den offenen Restbetrag (${formatEur(inv.remainingCents)}).`,
      );
      return;
    }

    this.actionBusy.set(true);
    try {
      const note = this.paymentNote().trim();
      const updated = await firstValueFrom(
        this.billing.recordPayment(inv.id, {
          amountCents: cents,
          method: this.paymentMethod(),
          note: note || undefined,
        }),
      );
      this.applyInvoiceDetail(updated);
      this.paymentNote.set('');
      this.toast.success(`Zahlung über ${formatEur(cents)} gebucht.`);
      await this.loadAll();
    } catch (err) {
      this.logger.warn('billing', 'record_payment_failed', { invoiceId: inv.id, err });
      this.toast.error(extractHttpErrorMessage(err, 'Zahlung konnte nicht gebucht werden.'));
    } finally {
      this.actionBusy.set(false);
    }
  }

  async deletePayment(invoiceId: number, paymentId: number): Promise<void> {
    this.actionBusy.set(true);
    try {
      const updated = await firstValueFrom(this.billing.deletePayment(invoiceId, paymentId));
      this.applyInvoiceDetail(updated);
      this.toast.info('Zahlung gelöscht.');
      await this.loadAll();
    } catch (err) {
      this.logger.warn('billing', 'delete_payment_failed', { invoiceId, paymentId, err });
      this.toast.error(extractHttpErrorMessage(err, 'Zahlung konnte nicht gelöscht werden.'));
    } finally {
      this.actionBusy.set(false);
    }
  }

  async voidInvoice(invoiceId: number): Promise<void> {
    this.actionBusy.set(true);
    try {
      const updated = await firstValueFrom(this.billing.voidInvoice(invoiceId));
      this.applyInvoiceDetail(updated);
      this.toast.info('Rechnung storniert.');
      await this.loadAll();
    } catch (err) {
      this.logger.warn('billing', 'void_invoice_failed', { invoiceId, err });
      this.toast.error(extractHttpErrorMessage(err, 'Rechnung konnte nicht storniert werden.'));
    } finally {
      this.actionBusy.set(false);
    }
  }

  async sendEmail(invoiceId: number): Promise<void> {
    this.actionBusy.set(true);
    try {
      await firstValueFrom(this.billing.sendInvoiceEmail(invoiceId));
      const detail = await firstValueFrom(this.billing.getInvoice(invoiceId));
      this.applyInvoiceDetail(detail);
      this.toast.success('Rechnungs-E-Mail wurde versendet bzw. eingereiht.');
      await this.loadAll();
    } catch (err) {
      this.logger.warn('billing', 'send_email_failed', { invoiceId, err });
      this.toast.error(extractHttpErrorMessage(err, 'E-Mail konnte nicht gesendet werden.'));
    } finally {
      this.actionBusy.set(false);
    }
  }

  openOutboxPreview(email: EmailOutboxDto): void {
    this.selectedOutbox.set(email);
    this.outboxPreviewMode.set('html');
    this.outboxPreviewOpen.set(true);
  }

  private applyInvoiceDetail(detail: InvoiceDetailDto): void {
    this.selectedInvoice.set(detail);
    this.paymentAmountInput.set(
      detail.remainingCents > 0 ? centsToInputString(detail.remainingCents) : '',
    );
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

  protected emailStatusLabel(status: InvoiceEmailStatus): string {
    switch (status) {
      case 'NOT_SENT':
        return 'Nicht gesendet';
      case 'QUEUED':
        return 'Warteschlange';
      case 'SENT':
        return 'Gesendet';
      case 'FAILED':
        return 'Fehler';
    }
  }

  protected emailBadgeVariant(status: InvoiceEmailStatus): ZBadgeVariants['variant'] {
    switch (status) {
      case 'NOT_SENT':
        return 'secondary';
      case 'QUEUED':
        return 'warning';
      case 'SENT':
        return 'success';
      case 'FAILED':
        return 'destructive';
    }
  }

  protected outboxStatusLabel(status: OutboxStatus): string {
    switch (status) {
      case 'QUEUED':
        return 'Warteschlange';
      case 'SENT':
        return 'Gesendet';
      case 'FAILED':
        return 'Fehler';
    }
  }

  protected outboxBadgeVariant(status: OutboxStatus): ZBadgeVariants['variant'] {
    switch (status) {
      case 'QUEUED':
        return 'warning';
      case 'SENT':
        return 'success';
      case 'FAILED':
        return 'destructive';
    }
  }
}

function slicePage<T>(items: readonly T[], page: number, pageSize: number): T[] {
  const totalPages = Math.max(1, Math.ceil(items.length / pageSize));
  const clampedPage = Math.min(Math.max(1, Math.floor(page)), totalPages);
  const start = (clampedPage - 1) * pageSize;
  return items.slice(start, start + pageSize);
}
