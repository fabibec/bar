import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import type { DeviceSnapshotDto, HeatingConfigPayload } from './api.models';

export type InvoiceStatus = 'OPEN' | 'PAID' | 'VOID';
export type InvoiceEmailStatus = 'NOT_SENT' | 'QUEUED' | 'SENT' | 'FAILED';
export type OutboxStatus = 'QUEUED' | 'SENT' | 'FAILED';
export type ActivityCategory = 'DRINK' | 'INVOICE' | 'PAYMENT' | 'HEATING' | 'USER' | 'SYSTEM';
export type ActivitySource = 'APP' | 'KIOSK' | 'SYSTEM';

export const ACTIVITY_CATEGORIES: readonly ActivityCategory[] = [
  'DRINK',
  'INVOICE',
  'PAYMENT',
  'HEATING',
  'USER',
  'SYSTEM',
] as const;

export const PAYMENT_METHODS = ['PayPal', 'Überweisung', 'Bar'] as const;

export const KIOSK_PIN_REGEX = /^[0-9]{4,8}$/;
export const HEX_COLOR_REGEX = /^#[0-9A-Fa-f]{6}$/;

export const EUR_MAX_DEFAULT = 1000;

export interface BalanceDto {
  userId: number;
  openEntriesCents: number;
  openEntriesCount: number;
  openInvoicesCents: number;
  openInvoicesCount: number;
  totalDueCents: number;
}

export interface InvoiceSummaryDto {
  id: number;
  invoiceNumber: string;
  userId: number;
  userDisplayName: string;
  userEmail: string | null;
  status: InvoiceStatus;
  totalCents: number;
  paidCents: number;
  remainingCents: number;
  dueDate: string;
  note: string | null;
  emailStatus: InvoiceEmailStatus;
  emailSentAt: string | null;
  createdAt: string;
  voidedAt: string | null;
}

export interface InvoiceLineItemDto {
  label: string;
  quantity: number;
  unitPriceCents: number;
  totalCents: number;
}

export interface InvoiceEntryDto {
  id: number;
  label: string;
  quantity: number;
  unitPriceCents: number;
  totalCents: number;
  source: string;
  note: string | null;
  createdAt: string;
}

export interface PaymentDto {
  id: number;
  invoiceId: number;
  amountCents: number;
  method: string;
  note: string | null;
  recordedBy: number | null;
  createdAt: string;
}

export interface InvoiceDetailDto extends InvoiceSummaryDto {
  createdBy: number | null;
  voidedBy: number | null;
  lineItems: InvoiceLineItemDto[];
  entries: InvoiceEntryDto[];
  payments: PaymentDto[];
  paypalUrl: string | null;
  iban: string | null;
  accountHolder: string | null;
}

export interface InvoiceRunRequest {
  userIds?: number[];
  note?: string;
}

export interface InvoiceRunResultDto {
  invoices: InvoiceSummaryDto[];
  createdCount: number;
  totalCents: number;
}

export interface RecordPaymentRequest {
  amountCents: number;
  method: string;
  note?: string;
}

export interface EmailOutboxDto {
  id: number;
  invoiceId: number | null;
  recipientEmail: string;
  subject: string;
  htmlBody: string;
  textBody: string;
  status: OutboxStatus;
  errorMessage: string | null;
  createdAt: string;
  sentAt: string | null;
}

export interface BarSettingsDto {
  barName: string;
  paypalMeTemplate: string;
  iban: string;
  accountHolder: string;
  invoiceDueDays: number;
  emailFromName: string;
  emailIntro: string;
  kioskPinConfigured: boolean;
}

export interface UpdateBarSettingsRequest {
  barName: string;
  paypalMeTemplate: string;
  iban: string;
  accountHolder: string;
  invoiceDueDays: number;
  emailFromName: string;
  emailIntro: string;
  newKioskPin?: string;
  clearKioskPin?: boolean;
}

export interface CategoryDto {
  id: number;
  name: string;
  color: string;
  sortOrder: number;
}

export interface CategoryRequest {
  name: string;
  color: string;
  sortOrder?: number;
}

export interface DrinkDto {
  id: number;
  categoryId: number | null;
  name: string;
  priceCents: number;
  icon: string | null;
  active: boolean;
  sortOrder: number;
}

export interface DrinkRequest {
  categoryId: number | null;
  name: string;
  priceCents: number;
  icon?: string | null;
  active?: boolean;
  sortOrder?: number;
}

export interface CatalogResponse {
  categories: CategoryDto[];
  drinks: DrinkDto[];
}

export interface DeleteDrinkResponse {
  deleted: boolean;
  deactivated: boolean;
  drink: DrinkDto | null;
}

export interface DrinkEntryDto {
  id: number;
  targetUserId: number;
  targetDisplayName: string;
  actorUserId: number;
  actorDisplayName: string;
  drinkId: number | null;
  label: string;
  quantity: number;
  unitPriceCents: number;
  totalCents: number;
  source: string;
  note: string | null;
  invoiceId: number | null;
  createdAt: string;
}

export interface ActivityLogDto {
  id: number;
  category: string;
  action: string;
  actorUserId: number | null;
  actorDisplayName: string | null;
  targetUserId: number | null;
  targetDisplayName: string | null;
  summary: string;
  metadataJson: string | null;
  source: string;
  createdAt: string;
}

const DE_EUR_FORMATTER = new Intl.NumberFormat('de-DE', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const DE_DATE_FORMATTER = new Intl.DateTimeFormat('de-DE', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

const DE_DATETIME_FORMATTER = new Intl.DateTimeFormat('de-DE', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

const ALLOWED_PAYPAL_HOSTS = new Set(['paypal.me', 'www.paypal.me']);

export function formatEur(cents: number): string {
  if (!Number.isFinite(cents) || !Number.isInteger(cents)) {
    throw new Error('Euro amount must be a finite integer number of cents.');
  }
  const formatted = DE_EUR_FORMATTER.format(cents / 100);
  // Normalize NBSP/NNBSP to standard space for deterministic rendering and assertions.
  return `${formatted.replace(/[\u00A0\u202F]/g, ' ')} €`;
}

export function centsToInputString(cents: number): string {
  if (!Number.isFinite(cents) || !Number.isInteger(cents)) {
    return '';
  }
  return (cents / 100).toFixed(2).replace('.', ',');
}

export function parseEurToCents(raw: string, maxEur = EUR_MAX_DEFAULT): number | null {
  if (typeof raw !== 'string' || !Number.isFinite(maxEur) || maxEur <= 0) {
    return null;
  }
  const cleaned = raw.replace(/€|\s+/g, '');
  if (!cleaned || cleaned.startsWith('-') || cleaned.startsWith('+')) {
    return null;
  }

  let normalized = cleaned;
  const hasComma = cleaned.includes(',');
  const hasDot = cleaned.includes('.');

  if (hasComma && hasDot) {
    if (cleaned.lastIndexOf(',') > cleaned.lastIndexOf('.')) {
      // German format: 1.234,56
      if (!/^\d{1,3}(\.\d{3})+,\d{1,2}$/.test(cleaned)) {
        return null;
      }
      normalized = cleaned.replaceAll('.', '').replace(',', '.');
    } else {
      // US format: 1,234.56
      if (!/^\d{1,3}(,\d{3})+\.\d{1,2}$/.test(cleaned)) {
        return null;
      }
      normalized = cleaned.replaceAll(',', '');
    }
  } else if (hasComma) {
    if (!/^\d+,\d{1,2}$/.test(cleaned)) {
      return null;
    }
    normalized = cleaned.replace(',', '.');
  } else if (hasDot) {
    if (!/^\d+\.\d{1,2}$/.test(cleaned)) {
      return null;
    }
  } else if (!/^\d+$/.test(cleaned)) {
    return null;
  }

  const [wholePart, fracPart = ''] = normalized.split('.');
  const euros = Number.parseInt(wholePart, 10);
  const centsPart = Number.parseInt(fracPart.padEnd(2, '0'), 10);
  if (!Number.isSafeInteger(euros) || !Number.isSafeInteger(centsPart)) {
    return null;
  }

  const totalCents = euros * 100 + centsPart;
  const maxCents = Math.round(maxEur * 100);
  if (!Number.isSafeInteger(totalCents) || totalCents <= 0 || totalCents > maxCents) {
    return null;
  }
  return totalCents;
}

function hasUnsafeUrlChars(value: string): boolean {
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f || code === 0x5c || /\s/.test(value[i])) {
      return true;
    }
  }
  return false;
}

export function isSafePaypalUrl(raw: string | null | undefined): boolean {
  if (typeof raw !== 'string') {
    return false;
  }
  const trimmed = raw.trim();
  if (!trimmed || hasUnsafeUrlChars(trimmed)) {
    return false;
  }
  const lower = trimmed.toLowerCase();
  if (!lower.startsWith('https://paypal.me/') && !lower.startsWith('https://www.paypal.me/')) {
    return false;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }

  if (parsed.protocol !== 'https:') {
    return false;
  }
  if (!ALLOWED_PAYPAL_HOSTS.has(parsed.hostname.toLowerCase())) {
    return false;
  }
  if (parsed.username !== '' || parsed.password !== '' || parsed.port !== '') {
    return false;
  }
  if (
    !parsed.pathname ||
    parsed.pathname === '/' ||
    parsed.pathname.includes('//') ||
    trimmed.includes('/../') ||
    trimmed.endsWith('/..') ||
    trimmed.includes('/./') ||
    trimmed.endsWith('/.')
  ) {
    return false;
  }
  return true;
}

export function isValidKioskPin(pin: string): boolean {
  return KIOSK_PIN_REGEX.test(pin);
}

export function isValidHexColor(color: string): boolean {
  return HEX_COLOR_REGEX.test(color);
}

export function formatShortDate(iso: string | null | undefined): string {
  if (!iso) {
    return '—';
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return DE_DATE_FORMATTER.format(date);
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) {
    return '—';
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return DE_DATETIME_FORMATTER.format(date);
}

export function extractHttpErrorMessage(err: unknown, fallback: string): string {
  if (typeof err === 'object' && err !== null && 'error' in err) {
    const body = (err as { error?: unknown }).error;
    if (typeof body === 'object' && body !== null && 'message' in body) {
      const msg = (body as { message?: unknown }).message;
      if (typeof msg === 'string' && msg.trim().length > 0) {
        return msg.trim();
      }
    }
  }
  return fallback;
}

@Injectable({
  providedIn: 'root',
})
export class BillingService {
  private readonly http = inject(HttpClient);

  getMyBalance(): Observable<BalanceDto> {
    return this.http.get<BalanceDto>('/api/balances/me');
  }

  getAllBalances(): Observable<BalanceDto[]> {
    return this.http.get<BalanceDto[]>('/api/balances');
  }

  runInvoices(req: InvoiceRunRequest = {}): Observable<InvoiceRunResultDto> {
    return this.http.post<InvoiceRunResultDto>('/api/invoices/run', req);
  }

  listInvoices(params?: {
    status?: InvoiceStatus;
    userId?: number;
  }): Observable<InvoiceSummaryDto[]> {
    let httpParams = new HttpParams();
    if (params?.status) {
      httpParams = httpParams.set('status', params.status);
    }
    if (params?.userId !== undefined) {
      httpParams = httpParams.set('userId', String(params.userId));
    }
    return this.http.get<InvoiceSummaryDto[]>('/api/invoices', { params: httpParams });
  }

  getInvoice(id: number): Observable<InvoiceDetailDto> {
    return this.http.get<InvoiceDetailDto>(`/api/invoices/${id}`);
  }

  recordPayment(id: number, req: RecordPaymentRequest): Observable<InvoiceDetailDto> {
    return this.http.post<InvoiceDetailDto>(`/api/invoices/${id}/payments`, req);
  }

  deletePayment(id: number, paymentId: number): Observable<InvoiceDetailDto> {
    return this.http.delete<InvoiceDetailDto>(`/api/invoices/${id}/payments/${paymentId}`);
  }

  voidInvoice(id: number): Observable<InvoiceDetailDto> {
    return this.http.post<InvoiceDetailDto>(`/api/invoices/${id}/void`, {});
  }

  sendInvoiceEmail(id: number): Observable<EmailOutboxDto> {
    return this.http.post<EmailOutboxDto>(`/api/invoices/${id}/send-email`, {});
  }

  listOutbox(limit?: number): Observable<EmailOutboxDto[]> {
    const params = limit !== undefined ? new HttpParams().set('limit', String(limit)) : undefined;
    return this.http.get<EmailOutboxDto[]>('/api/outbox', { params });
  }

  getSettings(): Observable<BarSettingsDto> {
    return this.http.get<BarSettingsDto>('/api/settings');
  }

  updateSettings(req: UpdateBarSettingsRequest): Observable<BarSettingsDto> {
    return this.http.put<BarSettingsDto>('/api/settings', req);
  }

  getCatalog(includeInactive = false): Observable<CatalogResponse> {
    const params = new HttpParams().set('includeInactive', String(includeInactive));
    return this.http.get<CatalogResponse>('/api/catalog', { params });
  }

  createCategory(req: CategoryRequest): Observable<CategoryDto> {
    return this.http.post<CategoryDto>('/api/catalog/categories', req);
  }

  updateCategory(id: number, req: CategoryRequest): Observable<CategoryDto> {
    return this.http.put<CategoryDto>(`/api/catalog/categories/${id}`, req);
  }

  deleteCategory(id: number): Observable<void> {
    return this.http.delete<void>(`/api/catalog/categories/${id}`);
  }

  createDrink(req: DrinkRequest): Observable<DrinkDto> {
    return this.http.post<DrinkDto>('/api/catalog/drinks', req);
  }

  updateDrink(id: number, req: DrinkRequest): Observable<DrinkDto> {
    return this.http.put<DrinkDto>(`/api/catalog/drinks/${id}`, req);
  }

  deleteDrink(id: number): Observable<DeleteDrinkResponse> {
    return this.http.delete<DeleteDrinkResponse>(`/api/catalog/drinks/${id}`);
  }

  getHeating(): Observable<DeviceSnapshotDto> {
    return this.http.get<DeviceSnapshotDto>('/api/heating');
  }

  updateHeating(payload: HeatingConfigPayload): Observable<DeviceSnapshotDto> {
    return this.http.put<DeviceSnapshotDto>('/api/heating', payload);
  }

  listActivity(params?: {
    limit?: number;
    category?: ActivityCategory;
    userId?: number;
  }): Observable<ActivityLogDto[]> {
    let httpParams = new HttpParams();
    if (params?.limit !== undefined) {
      httpParams = httpParams.set('limit', String(params.limit));
    }
    if (params?.category) {
      httpParams = httpParams.set('category', params.category);
    }
    if (params?.userId !== undefined) {
      httpParams = httpParams.set('userId', String(params.userId));
    }
    return this.http.get<ActivityLogDto[]>('/api/activity', { params: httpParams });
  }

  listMyEntries(userId: number): Observable<DrinkEntryDto[]> {
    const params = new HttpParams()
      .set('userId', String(userId))
      .set('onlyOpen', 'true')
      .set('limit', '20');
    return this.http.get<DrinkEntryDto[]>('/api/entries', { params });
  }
}
