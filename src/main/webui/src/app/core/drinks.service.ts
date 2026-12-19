import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { Observable } from 'rxjs';
import { isApiErrorDto } from './api.models';

export const MAX_CUSTOM_PRICE_CENTS = 100_000; // 1.000,00 €
export const MAX_CUSTOM_LABEL_LENGTH = 80;
export const MAX_ENTRY_NOTE_LENGTH = 200;

export type DrinkEntrySource = 'APP' | 'KIOSK';

export interface DrinkCategoryDto {
  id: number;
  name: string;
  color: string;
  sortOrder: number;
}

export interface DrinkDto {
  id: number;
  categoryId: number;
  name: string;
  priceCents: number;
  icon: string | null;
  active: boolean;
  sortOrder: number;
}

export interface CatalogResponseDto {
  categories: DrinkCategoryDto[];
  drinks: DrinkDto[];
}

export interface DeleteDrinkResponseDto {
  deleted: boolean;
  deactivated: boolean;
  drink: DrinkDto | null;
}

export interface CategoryRequest {
  name: string;
  color?: string | null;
  sortOrder?: number | null;
}

export interface DrinkRequest {
  categoryId: number;
  name: string;
  priceCents: number;
  icon?: string | null;
  active?: boolean | null;
  sortOrder?: number | null;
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

export interface CreateDrinkEntryRequest {
  targetUserId: number;
  drinkId?: number | null;
  quantity?: number;
  source?: DrinkEntrySource;
  note?: string | null;
  customLabel?: string | null;
  customPriceCents?: number | null;
}

export interface ListEntriesParams {
  userId?: number;
  from?: string;
  to?: string;
  onlyOpen?: boolean;
  limit?: number;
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

export interface ListActivityParams {
  limit?: number;
  category?: string;
  userId?: number;
}

export interface VerifyPinResponseDto {
  valid: boolean;
  pinConfigured: boolean;
  attemptsRemaining?: number;
}

const EUR_INPUT_REGEX = /^(\d+)(?:[.,](\d{1,2}))?$/;
const SAFE_HEX_COLOR_REGEX = /^#[0-9a-fA-F]{6}$/;

export function formatEur(cents: number): string {
  if (!Number.isFinite(cents)) {
    return '0,00 €';
  }
  const rounded = Math.trunc(cents);
  const negative = rounded < 0;
  const abs = Math.abs(rounded);
  const euros = Math.floor(abs / 100);
  const rest = abs % 100;
  const euroStr = String(euros).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const centStr = String(rest).padStart(2, '0');
  return `${negative ? '-' : ''}${euroStr},${centStr} €`;
}

export function parseEurToCents(raw: string): number | null {
  if (typeof raw !== 'string') {
    return null;
  }
  const cleaned = raw.trim().replace(/\s*€$/, '');
  if (!cleaned) {
    return null;
  }
  const match = EUR_INPUT_REGEX.exec(cleaned);
  if (!match) {
    return null;
  }
  const euros = Number.parseInt(match[1], 10);
  const fractionRaw = match[2] ?? '';
  const centsPart =
    fractionRaw.length === 0
      ? 0
      : fractionRaw.length === 1
        ? Number.parseInt(fractionRaw, 10) * 10
        : Number.parseInt(fractionRaw, 10);
  if (!Number.isSafeInteger(euros) || !Number.isSafeInteger(centsPart)) {
    return null;
  }
  const total = euros * 100 + centsPart;
  if (!Number.isSafeInteger(total) || total <= 0 || total > MAX_CUSTOM_PRICE_CENTS) {
    return null;
  }
  return total;
}

export function safeHexColor(value: string | null | undefined, fallback = '#007aff'): string {
  if (value && SAFE_HEX_COLOR_REGEX.test(value)) {
    return value;
  }
  return fallback;
}

export function formatRelativeTime(iso: string, nowMs = Date.now()): string {
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) {
    return '';
  }
  const diffSec = Math.max(0, Math.floor((nowMs - parsed) / 1000));
  if (diffSec < 60) {
    return 'Gerade eben';
  }
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    return `vor ${diffMin} Min.`;
  }
  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) {
    return `vor ${diffHours} Std.`;
  }
  const date = new Date(parsed);
  const day = String(date.getDate()).padStart(2, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const hours = String(date.getHours()).padStart(2, '0');
  const mins = String(date.getMinutes()).padStart(2, '0');
  return `${day}.${month}. ${hours}:${mins}`;
}

export function extractErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof HttpErrorResponse) {
    if (isApiErrorDto(err.error) && err.error.message.trim().length > 0) {
      return err.error.message;
    }
    if (err.status === 0) {
      return 'Keine Verbindung zum Server.';
    }
    if (err.status === 429) {
      return 'Zu viele Versuche. Bitte später erneut versuchen.';
    }
  }
  return fallback;
}

@Injectable({
  providedIn: 'root',
})
export class DrinksService {
  private readonly http = inject(HttpClient);

  getCatalog(includeInactive = false): Observable<CatalogResponseDto> {
    const params = includeInactive ? new HttpParams().set('includeInactive', 'true') : undefined;
    return this.http.get<CatalogResponseDto>('/api/catalog', { params });
  }

  createCategory(req: CategoryRequest): Observable<DrinkCategoryDto> {
    return this.http.post<DrinkCategoryDto>('/api/catalog/categories', req);
  }

  updateCategory(id: number, req: CategoryRequest): Observable<DrinkCategoryDto> {
    return this.http.put<DrinkCategoryDto>(`/api/catalog/categories/${id}`, req);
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

  deleteDrink(id: number): Observable<DeleteDrinkResponseDto> {
    return this.http.delete<DeleteDrinkResponseDto>(`/api/catalog/drinks/${id}`);
  }

  createEntry(req: CreateDrinkEntryRequest): Observable<DrinkEntryDto> {
    return this.http.post<DrinkEntryDto>('/api/entries', req);
  }

  listEntries(params?: ListEntriesParams): Observable<DrinkEntryDto[]> {
    let httpParams = new HttpParams();
    if (params?.userId !== undefined) {
      httpParams = httpParams.set('userId', String(params.userId));
    }
    if (params?.from) {
      httpParams = httpParams.set('from', params.from);
    }
    if (params?.to) {
      httpParams = httpParams.set('to', params.to);
    }
    if (params?.onlyOpen) {
      httpParams = httpParams.set('onlyOpen', 'true');
    }
    if (params?.limit !== undefined) {
      httpParams = httpParams.set('limit', String(params.limit));
    }
    return this.http.get<DrinkEntryDto[]>('/api/entries', { params: httpParams });
  }

  deleteEntry(id: number): Observable<void> {
    return this.http.delete<void>(`/api/entries/${id}`);
  }

  listActivity(params?: ListActivityParams): Observable<ActivityLogDto[]> {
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

  verifyKioskPin(pin: string): Observable<VerifyPinResponseDto> {
    return this.http.post<VerifyPinResponseDto>('/api/kiosk/verify-pin', { pin });
  }
}
