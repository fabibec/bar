import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  buildHeatingIntervals,
  computeHistoryStats,
  formatHeatingDuration,
  formatTempAxisTick,
  HistoryComponent,
  type HistoryResponseDTO,
  isValidHistoryResponse,
} from './history';

function makeResponse(overrides: Partial<HistoryResponseDTO> = {}): HistoryResponseDTO {
  return {
    hours: 24,
    climate: [
      { recordedAt: '2026-12-19T10:00:00Z', temperature: 18.0, humidity: 50, battery: 90 },
      { recordedAt: '2026-12-19T11:00:00Z', temperature: 20.0, humidity: 48, battery: 89 },
      { recordedAt: '2026-12-19T12:00:00Z', temperature: 22.0, humidity: 46, battery: 88 },
    ],
    switches: [
      { recordedAt: '2026-12-19T10:00:00Z', isOn: true },
      { recordedAt: '2026-12-19T11:15:00Z', isOn: false },
    ],
    truncated: false,
    ...overrides,
  };
}

describe('History helpers', () => {
  it('validates API response structure strictly', () => {
    expect(isValidHistoryResponse(makeResponse())).toBe(true);
    expect(isValidHistoryResponse(null)).toBe(false);
    expect(
      isValidHistoryResponse({ hours: 'bad', climate: [], switches: [], truncated: false }),
    ).toBe(false);
    expect(
      isValidHistoryResponse({ hours: 24, climate: 'not-array', switches: [], truncated: false }),
    ).toBe(false);
    expect(
      isValidHistoryResponse({
        hours: 24,
        climate: [{ recordedAt: 'not-a-date', temperature: 20, humidity: 50, battery: 80 }],
        switches: [],
        truncated: false,
      }),
    ).toBe(false);
    expect(
      isValidHistoryResponse({
        hours: 24,
        climate: [],
        switches: [{ recordedAt: '2026-12-19T10:00:00Z', isOn: 'yes' }],
        truncated: false,
      }),
    ).toBe(false);
  });

  it('builds heating intervals and clamps open intervals to window bounds', () => {
    const start = Date.parse('2026-12-19T10:00:00Z');
    const end = Date.parse('2026-12-19T14:00:00Z');
    const intervals = buildHeatingIntervals(
      [
        { recordedAt: '2026-12-19T13:00:00Z', isOn: true },
        { recordedAt: '2026-12-19T11:00:00Z', isOn: false },
        { recordedAt: '2026-12-19T09:30:00Z', isOn: true },
      ],
      start,
      end,
    );

    expect(intervals).toEqual([
      { start, end: Date.parse('2026-12-19T11:00:00Z') },
      { start: Date.parse('2026-12-19T13:00:00Z'), end },
    ]);
  });

  it('computes min, avg, max temperature and total heating minutes', () => {
    const start = Date.parse('2026-12-19T10:00:00Z');
    const end = Date.parse('2026-12-19T13:00:00Z');
    const stats = computeHistoryStats(
      [
        { recordedAt: '2026-12-19T10:00:00Z', temperature: 18.0, humidity: 50, battery: 90 },
        { recordedAt: '2026-12-19T11:00:00Z', temperature: null, humidity: 48, battery: 89 },
        { recordedAt: '2026-12-19T12:00:00Z', temperature: 22.0, humidity: 46, battery: 88 },
        { recordedAt: '2026-12-19T12:30:00Z', temperature: 20.0, humidity: 45, battery: 88 },
      ],
      [
        { recordedAt: '2026-12-19T10:00:00Z', isOn: true },
        { recordedAt: '2026-12-19T11:15:00Z', isOn: false },
      ],
      start,
      end,
    );

    expect(stats.minTemp).toBe(18);
    expect(stats.maxTemp).toBe(22);
    expect(stats.avgTemp).toBe(20);
    expect(stats.heatingMinutes).toBe(75);
  });

  it('formats heating durations cleanly in German', () => {
    expect(formatHeatingDuration(null)).toBe('–');
    expect(formatHeatingDuration(0)).toBe('0 Min.');
    expect(formatHeatingDuration(45)).toBe('45 Min.');
    expect(formatHeatingDuration(60)).toBe('1 Std.');
    expect(formatHeatingDuration(75)).toBe('1 Std. 15 Min.');
  });

  it('formats temperature Y-axis ticks without duplicate rounded integers', () => {
    expect(formatTempAxisTick(20)).toBe('20°');
    expect(formatTempAxisTick(20.5)).toBe('20,5°');
    expect(formatTempAxisTick(21)).toBe('21°');
    expect(formatTempAxisTick('19.25')).toBe('19,3°');
    expect(formatTempAxisTick(Number.NaN)).toBe('');
  });
});

describe('HistoryComponent', () => {
  let fixture: ComponentFixture<HistoryComponent>;
  let httpMock: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HistoryComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    }).compileComponents();

    httpMock = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(HistoryComponent);
    fixture.detectChanges();
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('loads 24h history by default and renders KPI summary', () => {
    const req = httpMock.expectOne('/api/history?hours=24');
    expect(req.request.method).toBe('GET');
    req.flush(makeResponse());
    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('[data-testid="kpi-min"]')?.textContent).toContain('18,0 °C');
    expect(el.querySelector('[data-testid="kpi-avg"]')?.textContent).toContain('20,0 °C');
    expect(el.querySelector('[data-testid="kpi-max"]')?.textContent).toContain('22,0 °C');
    expect(el.querySelector('[data-testid="kpi-heating"]')?.textContent).toContain(
      '1 Std. 15 Min.',
    );
  });

  it('requests exact hours when switching timeframe tabs', () => {
    httpMock.expectOne('/api/history?hours=24').flush(makeResponse({ hours: 24 }));
    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;
    const cases: Array<{ label: string; hours: number }> = [
      { label: '3T', hours: 72 },
      { label: '7T', hours: 168 },
      { label: '14T', hours: 336 },
      { label: '24h', hours: 24 },
    ];

    for (const item of cases) {
      const tabButtons = Array.from(el.querySelectorAll('[role="tab"]')) as HTMLButtonElement[];
      const btn = tabButtons.find((b) => b.textContent?.trim() === item.label);
      expect(btn).toBeDefined();
      btn?.click();
      fixture.detectChanges();

      const req = httpMock.expectOne(`/api/history?hours=${item.hours}`);
      req.flush(makeResponse({ hours: item.hours }));
      fixture.detectChanges();
    }
  });

  it('renders calm empty state when no climate readings exist', () => {
    httpMock.expectOne('/api/history?hours=24').flush(makeResponse({ climate: [], switches: [] }));
    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('[data-testid="history-empty"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="kpi-min"]')?.textContent).toContain('–');
  });

  it('renders error state and retries cleanly on HTTP failure', () => {
    httpMock
      .expectOne('/api/history?hours=24')
      .flush(
        { error: { code: 'internal_error', message: 'Boom' } },
        { status: 500, statusText: 'Error' },
      );
    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('[data-testid="history-error"]')).not.toBeNull();

    const retryBtn = el.querySelector('[data-testid="history-retry"]') as HTMLButtonElement;
    retryBtn.click();
    fixture.detectChanges();

    httpMock.expectOne('/api/history?hours=24').flush(makeResponse());
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="history-error"]')).toBeNull();
    expect(el.querySelector('[data-testid="kpi-avg"]')?.textContent).toContain('20,0 °C');
  });

  it('shows permission message on HTTP 403', () => {
    httpMock
      .expectOne('/api/history?hours=24')
      .flush(
        { error: { code: 'forbidden', message: 'Forbidden' } },
        { status: 403, statusText: 'Forbidden' },
      );
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain('Berechtigung');
  });

  it('rejects malformed payloads and shows error state', () => {
    httpMock.expectOne('/api/history?hours=24').flush({ invalid: true });
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('[data-testid="history-error"]')).not.toBeNull();
  });

  it('toggles humidity overlay pill', () => {
    httpMock.expectOne('/api/history?hours=24').flush(makeResponse());
    fixture.detectChanges();

    const toggleBtn = fixture.nativeElement.querySelector(
      '[data-testid="humidity-toggle"]',
    ) as HTMLButtonElement;
    expect(toggleBtn.getAttribute('aria-pressed')).toBe('false');
    toggleBtn.click();
    fixture.detectChanges();
    expect(toggleBtn.getAttribute('aria-pressed')).toBe('true');
  });

  it('ignores stale out-of-order responses when switching timeframe quickly', () => {
    const req24 = httpMock.expectOne('/api/history?hours=24');

    const tabButtons = Array.from(
      fixture.nativeElement.querySelectorAll('[role="tab"]'),
    ) as HTMLButtonElement[];
    const btn168 = tabButtons.find((b) => b.textContent?.trim() === '7T') as HTMLButtonElement;
    btn168.click();
    fixture.detectChanges();

    const req168 = httpMock.expectOne('/api/history?hours=168');
    req168.flush(
      makeResponse({
        hours: 168,
        climate: [
          { recordedAt: '2026-12-18T10:00:00Z', temperature: 25.5, humidity: 40, battery: 80 },
        ],
      }),
    );
    // Older 24h response arrives late and must be ignored.
    req24.flush(
      makeResponse({
        hours: 24,
        climate: [
          { recordedAt: '2026-12-19T10:00:00Z', temperature: 11.1, humidity: 40, battery: 80 },
        ],
      }),
    );
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('[data-testid="kpi-avg"]')?.textContent).toContain(
      '25,5 °C',
    );
  });

  it('paginates switch events at 10 per page and resets to page 1 on timeframe change', () => {
    const switches = Array.from({ length: 14 }, (_, idx) => ({
      recordedAt: `2026-12-19T${String(10 + Math.floor(idx / 2)).padStart(2, '0')}:${idx % 2 === 0 ? '00' : '30'}:00Z`,
      isOn: idx % 2 === 0,
    }));

    httpMock.expectOne('/api/history?hours=24').flush(makeResponse({ switches }));
    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;
    const rowsPage1 = el.querySelectorAll('[data-testid="switch-events-table"] tbody tr');
    expect(rowsPage1.length).toBe(10);

    const pagination = el.querySelector(
      '[data-testid="switch-events-pagination"]',
    ) as HTMLElement | null;
    expect(pagination).not.toBeNull();
    expect(pagination?.textContent).toContain('1–10 von 14');

    const page2Btn = pagination?.querySelector(
      '[data-testid="pagination-page-2"]',
    ) as HTMLButtonElement;
    page2Btn.click();
    fixture.detectChanges();

    const rowsPage2 = el.querySelectorAll('[data-testid="switch-events-table"] tbody tr');
    expect(rowsPage2.length).toBe(4);
    expect(pagination?.textContent).toContain('11–14 von 14');

    // Switching timeframe resets switch events pagination back to page 1
    const tabButtons = Array.from(el.querySelectorAll('[role="tab"]')) as HTMLButtonElement[];
    const tab7d = tabButtons.find((b) => b.textContent?.trim() === '7T') as HTMLButtonElement;
    tab7d.click();
    fixture.detectChanges();

    httpMock.expectOne('/api/history?hours=168').flush(makeResponse({ hours: 168, switches }));
    fixture.detectChanges();

    expect(el.querySelectorAll('[data-testid="switch-events-table"] tbody tr').length).toBe(10);
    expect(el.querySelector('[data-testid="switch-events-pagination"]')?.textContent).toContain(
      '1–10 von 14',
    );
  });

  it('renders z-empty for switch events when no relay switches occurred', () => {
    httpMock.expectOne('/api/history?hours=24').flush(makeResponse({ switches: [] }));
    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;
    const card = el.querySelector('[data-testid="switch-events-card"]');
    expect(card?.querySelector('z-empty')).not.toBeNull();
  });
});
