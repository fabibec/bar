import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import {
  type AfterViewInit,
  Component,
  computed,
  DestroyRef,
  type ElementRef,
  effect,
  inject,
  signal,
  ViewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import {
  Chart,
  Filler,
  Legend,
  LinearScale,
  LineController,
  LineElement,
  type Plugin,
  PointElement,
  TimeScale,
  Tooltip,
} from 'chart.js';
import 'chartjs-adapter-date-fns';
import { de } from 'date-fns/locale';
import {
  AlertCircle,
  ChevronLeft,
  Droplets,
  Flame,
  LucideAngularModule,
  RefreshCw,
  Thermometer,
} from 'lucide-angular';
import { LoggerService } from '../../core/logger.service';
import { ThemeService } from '../../core/theme.service';
import {
  ZBadgeComponent,
  ZButtonComponent,
  ZCardComponent,
  ZSkeletonComponent,
} from '../../shared/components';

Chart.register(
  LineController,
  LineElement,
  PointElement,
  LinearScale,
  TimeScale,
  Tooltip,
  Filler,
  Legend,
);

export type HistoryTimeframeHours = 24 | 72 | 168 | 336;

export interface HistoryClimatePoint {
  recordedAt: string;
  temperature: number | null;
  humidity: number | null;
  battery: number | null;
}

export interface HistorySwitchPoint {
  recordedAt: string;
  isOn: boolean;
}

export interface HistoryResponseDTO {
  hours: number;
  climate: HistoryClimatePoint[];
  switches: HistorySwitchPoint[];
  truncated: boolean;
}

export interface HeatingInterval {
  start: number;
  end: number;
}

export interface HistoryStats {
  minTemp: number | null;
  avgTemp: number | null;
  maxTemp: number | null;
  heatingMinutes: number | null;
}

interface TimeframeOption {
  label: string;
  hours: HistoryTimeframeHours;
}

export const TIMEFRAME_OPTIONS: readonly TimeframeOption[] = [
  { label: '24h', hours: 24 },
  { label: '3T', hours: 72 },
  { label: '7T', hours: 168 },
  { label: '14T', hours: 336 },
];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidIsoTimestamp(value: unknown): value is string {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}

function isNullableFiniteNumber(value: unknown): value is number | null {
  return (
    value === null || value === undefined || (typeof value === 'number' && Number.isFinite(value))
  );
}

export function isValidHistoryResponse(value: unknown): value is HistoryResponseDTO {
  if (!isRecord(value)) {
    return false;
  }
  if (typeof value['hours'] !== 'number' || !Number.isFinite(value['hours'])) {
    return false;
  }
  if (typeof value['truncated'] !== 'boolean') {
    return false;
  }
  if (!Array.isArray(value['climate']) || !Array.isArray(value['switches'])) {
    return false;
  }

  for (const point of value['climate']) {
    if (!isRecord(point)) {
      return false;
    }
    if (
      !isValidIsoTimestamp(point['recordedAt']) ||
      !isNullableFiniteNumber(point['temperature']) ||
      !isNullableFiniteNumber(point['humidity']) ||
      !isNullableFiniteNumber(point['battery'])
    ) {
      return false;
    }
  }

  for (const point of value['switches']) {
    if (!isRecord(point)) {
      return false;
    }
    if (!isValidIsoTimestamp(point['recordedAt']) || typeof point['isOn'] !== 'boolean') {
      return false;
    }
  }

  return true;
}

export function buildHeatingIntervals(
  switches: readonly HistorySwitchPoint[],
  windowStartMs: number,
  windowEndMs: number,
): HeatingInterval[] {
  if (switches.length === 0 || windowEndMs <= windowStartMs) {
    return [];
  }

  const ordered = switches
    .map((point) => ({ ts: Date.parse(point.recordedAt), isOn: point.isOn }))
    .filter((item) => Number.isFinite(item.ts))
    .sort((a, b) => a.ts - b.ts);

  const intervals: HeatingInterval[] = [];
  let activeStart: number | null = null;

  for (const event of ordered) {
    if (event.isOn && activeStart === null) {
      activeStart = Math.max(event.ts, windowStartMs);
    } else if (!event.isOn && activeStart !== null) {
      const end = Math.min(Math.max(event.ts, activeStart), windowEndMs);
      if (end > activeStart) {
        intervals.push({ start: activeStart, end });
      }
      activeStart = null;
    }
  }

  if (activeStart !== null && windowEndMs > activeStart) {
    intervals.push({ start: activeStart, end: windowEndMs });
  }

  return intervals;
}

export function computeHistoryStats(
  climate: readonly HistoryClimatePoint[],
  switches: readonly HistorySwitchPoint[],
  windowStartMs: number,
  windowEndMs: number,
): HistoryStats {
  const temps = climate
    .map((point) => point.temperature)
    .filter((value): value is number => typeof value === 'number' && Number.isFinite(value));

  let minTemp: number | null = null;
  let maxTemp: number | null = null;
  let avgTemp: number | null = null;

  if (temps.length > 0) {
    minTemp = Math.min(...temps);
    maxTemp = Math.max(...temps);
    avgTemp = temps.reduce((sum, v) => sum + v, 0) / temps.length;
  }

  let heatingMinutes: number | null = null;
  if (switches.length > 0) {
    const intervals = buildHeatingIntervals(switches, windowStartMs, windowEndMs);
    const totalMs = intervals.reduce((sum, item) => sum + (item.end - item.start), 0);
    heatingMinutes = Math.round(totalMs / 60_000);
  }

  return { minTemp, avgTemp, maxTemp, heatingMinutes };
}

export function formatKpiTemp(value: number | null): string {
  if (value === null || !Number.isFinite(value)) {
    return '–';
  }
  return `${value.toFixed(1).replace('.', ',')} °C`;
}

export function formatTempAxisTick(value: string | number): string {
  const num = Number(value);
  if (!Number.isFinite(num)) {
    return '';
  }
  return Number.isInteger(num) ? `${num}°` : `${num.toFixed(1).replace('.', ',')}°`;
}

export function formatHeatingDuration(minutes: number | null): string {
  if (minutes === null || !Number.isFinite(minutes) || minutes < 0) {
    return '–';
  }
  if (minutes < 60) {
    return `${Math.round(minutes)} Min.`;
  }
  const hours = Math.floor(minutes / 60);
  const rest = Math.round(minutes % 60);
  return rest === 0 ? `${hours} Std.` : `${hours} Std. ${rest} Min.`;
}

interface HeatingBandsPluginOptions {
  intervals: HeatingInterval[];
  fillColor: string;
}

function createHeatingBandsPlugin(options: HeatingBandsPluginOptions): Plugin<'line'> {
  return {
    id: 'heatingBands',
    beforeDatasetsDraw(chart) {
      const { ctx, chartArea, scales } = chart;
      const xScale = scales['x'];
      if (!chartArea || !xScale || options.intervals.length === 0) {
        return;
      }

      ctx.save();
      ctx.fillStyle = options.fillColor;

      for (const interval of options.intervals) {
        const rawStart = xScale.getPixelForValue(interval.start);
        const rawEnd = xScale.getPixelForValue(interval.end);
        const startX = Math.max(chartArea.left, Math.min(rawStart, rawEnd));
        const endX = Math.min(chartArea.right, Math.max(rawStart, rawEnd));
        if (endX > startX) {
          ctx.fillRect(startX, chartArea.top, endX - startX, chartArea.bottom - chartArea.top);
        }
      }

      ctx.restore();
    },
  };
}

@Component({
  selector: 'app-history',
  standalone: true,
  imports: [
    RouterLink,
    LucideAngularModule,
    ZBadgeComponent,
    ZButtonComponent,
    ZCardComponent,
    ZSkeletonComponent,
  ],
  template: `
    <section class="space-y-5">
      <header class="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div class="space-y-1">
          <a
            routerLink="/dashboard"
            class="inline-flex items-center gap-1 text-[14px] font-medium text-[var(--accent)] hover:underline"
          >
            <lucide-icon [img]="chevronLeftIcon" [size]="16" />
            Zurück
          </a>
          <h1 class="text-[28px] font-bold tracking-tight text-[var(--text)] leading-tight">
            Verlauf
          </h1>
        </div>

        <!-- Apple-style segmented timeframe control -->
        <div
          role="group"
          aria-label="Zeitraum wählen"
          class="inline-flex w-full sm:w-auto rounded-2xl bg-[var(--surface-muted)] p-1 border border-[var(--border)]"
        >
          @for (option of timeframeOptions; track option.hours) {
            <button
              [attr.data-testid]="'timeframe-' + option.hours"
              type="button"
              [attr.aria-pressed]="selectedHours() === option.hours"
              (click)="selectTimeframe(option.hours)"
              class="flex-1 sm:flex-none min-h-[36px] rounded-xl px-3.5 text-[13px] font-semibold transition-all cursor-pointer tabular-nums"
              [class.bg-[var(--surface)]]="selectedHours() === option.hours"
              [class.text-[var(--text)]]="selectedHours() === option.hours"
              [class.shadow-sm]="selectedHours() === option.hours"
              [class.text-[var(--text-muted)]]="selectedHours() !== option.hours"
            >
              {{ option.label }}
            </button>
          }
        </div>
      </header>

      <!-- KPI Summary Row -->
      <div class="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <z-card class="p-4">
          <p class="text-[12px] font-medium text-[var(--text-muted)]">Min</p>
          <p
            data-testid="kpi-min"
            class="mt-1 tabular-nums text-[20px] font-bold tracking-tight text-[var(--text)]"
          >
            {{ formattedMin() }}
          </p>
        </z-card>

        <z-card class="p-4">
          <p class="text-[12px] font-medium text-[var(--text-muted)]">Ø Temperatur</p>
          <p
            data-testid="kpi-avg"
            class="mt-1 tabular-nums text-[20px] font-bold tracking-tight text-[var(--text)]"
          >
            {{ formattedAvg() }}
          </p>
        </z-card>

        <z-card class="p-4">
          <p class="text-[12px] font-medium text-[var(--text-muted)]">Max</p>
          <p
            data-testid="kpi-max"
            class="mt-1 tabular-nums text-[20px] font-bold tracking-tight text-[var(--text)]"
          >
            {{ formattedMax() }}
          </p>
        </z-card>

        <z-card class="p-4">
          <div class="flex items-center gap-1.5 text-[12px] font-medium text-[var(--text-muted)]">
            <lucide-icon [img]="flameIcon" [size]="13" class="text-[var(--warning)]" />
            <span>Heizzeit</span>
          </div>
          <p
            data-testid="kpi-heating"
            class="mt-1 tabular-nums text-[20px] font-bold tracking-tight text-[var(--text)]"
          >
            {{ formattedHeating() }}
          </p>
        </z-card>
      </div>

      <!-- Chart Card -->
      <z-card class="space-y-4">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <div class="flex flex-wrap items-center gap-2">
            <button
              data-testid="humidity-toggle"
              type="button"
              [attr.aria-pressed]="showHumidity()"
              (click)="toggleHumidity()"
              class="inline-flex min-h-[34px] items-center gap-1.5 rounded-full border px-3 text-[13px] font-medium transition-colors cursor-pointer"
              [class.border-[var(--accent)]]="showHumidity()"
              [class.bg-[var(--accent-soft)]]="showHumidity()"
              [class.text-[var(--accent)]]="showHumidity()"
              [class.border-[var(--border)]]="!showHumidity()"
              [class.bg-transparent]="!showHumidity()"
              [class.text-[var(--text-muted)]]="!showHumidity()"
            >
              <lucide-icon
                [img]="showHumidity() ? dropletsIcon : thermometerIcon"
                [size]="14"
              />
              {{ showHumidity() ? '+ Luftfeuchte' : 'Temperatur' }}
            </button>

            <z-badge variant="warning" class="gap-1.5">
              <span class="h-2 w-2 rounded-sm bg-[var(--warning)]/70"></span>
              Heizung aktiv
            </z-badge>
          </div>

          @if (data()?.truncated) {
            <span class="text-[12px] text-[var(--text-muted)]">
              Auf 400 Messpunkte verdichtet
            </span>
          }
        </div>

        @if (loading()) {
          <div class="space-y-3 py-2">
            <z-skeleton class="h-[260px] w-full rounded-2xl" />
          </div>
        } @else if (errorMessage(); as error) {
          <div
            data-testid="history-error"
            role="alert"
            class="flex flex-col items-center justify-center gap-3 py-12 text-center"
          >
            <div
              class="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--danger-soft)] text-[var(--danger)]"
            >
              <lucide-icon [img]="alertIcon" [size]="24" />
            </div>
            <p class="max-w-sm text-[14px] text-[var(--text)]">{{ error }}</p>
            <button
              z-button
              data-testid="history-retry"
              type="button"
              variant="secondary"
              size="sm"
              (click)="retry()"
            >
              <lucide-icon [img]="refreshIcon" [size]="14" />
              Erneut versuchen
            </button>
          </div>
        } @else if (isEmpty()) {
          <div
            data-testid="history-empty"
            class="flex flex-col items-center justify-center gap-2 py-14 text-center"
          >
            <div
              class="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--surface-muted)] text-[var(--text-muted)]"
            >
              <lucide-icon [img]="thermometerIcon" [size]="24" />
            </div>
            <p class="text-[15px] font-semibold text-[var(--text)]">Noch keine Messwerte</p>
            <p class="max-w-xs text-[13px] text-[var(--text-muted)]">
              Für den gewählten Zeitraum wurden bislang keine Klimadaten aufgezeichnet.
            </p>
          </div>
        } @else {
          <div class="relative h-[280px] sm:h-[320px] w-full">
            <canvas
              #historyCanvas
              aria-label="Temperatur- und Heizungsverlauf"
              class="h-full w-full"
            ></canvas>
          </div>
        }
      </z-card>
    </section>
  `,
})
export class HistoryComponent implements AfterViewInit {
  private readonly http = inject(HttpClient);
  private readonly logger = inject(LoggerService);
  private readonly theme = inject(ThemeService);
  private readonly destroyRef = inject(DestroyRef);

  @ViewChild('historyCanvas') private canvasRef?: ElementRef<HTMLCanvasElement>;

  private chart: Chart<'line', Array<{ x: number; y: number | null }>> | null = null;
  private viewReady = false;
  private requestSeq = 0;

  protected readonly timeframeOptions = TIMEFRAME_OPTIONS;
  protected readonly chevronLeftIcon = ChevronLeft;
  protected readonly thermometerIcon = Thermometer;
  protected readonly dropletsIcon = Droplets;
  protected readonly flameIcon = Flame;
  protected readonly alertIcon = AlertCircle;
  protected readonly refreshIcon = RefreshCw;

  protected readonly selectedHours = signal<HistoryTimeframeHours>(24);
  protected readonly showHumidity = signal(false);
  protected readonly loading = signal(false);
  protected readonly errorMessage = signal<string | null>(null);
  protected readonly data = signal<HistoryResponseDTO | null>(null);

  protected readonly isEmpty = computed(() => {
    const current = this.data();
    return current !== null && current.climate.length === 0;
  });

  protected readonly stats = computed<HistoryStats>(() => {
    const current = this.data();
    if (!current || (current.climate.length === 0 && current.switches.length === 0)) {
      return { minTemp: null, avgTemp: null, maxTemp: null, heatingMinutes: null };
    }
    const windowEndMs = this.resolveWindowEnd(current);
    const windowStartMs = windowEndMs - current.hours * 3_600_000;
    return computeHistoryStats(current.climate, current.switches, windowStartMs, windowEndMs);
  });

  protected readonly formattedMin = computed(() => formatKpiTemp(this.stats().minTemp));
  protected readonly formattedAvg = computed(() => formatKpiTemp(this.stats().avgTemp));
  protected readonly formattedMax = computed(() => formatKpiTemp(this.stats().maxTemp));
  protected readonly formattedHeating = computed(() =>
    formatHeatingDuration(this.stats().heatingMinutes),
  );

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.destroyChart();
    });

    effect(() => {
      const current = this.data();
      const showHumidity = this.showHumidity();
      // Re-render when theme toggles so canvas reads updated CSS tokens.
      this.theme.isDark();
      const loading = this.loading();
      const error = this.errorMessage();

      if (!this.viewReady) {
        return;
      }

      if (loading || error || !current || current.climate.length === 0) {
        this.destroyChart();
        return;
      }

      queueMicrotask(() => {
        this.renderChart(current, showHumidity);
      });
    });

    this.loadHistory(this.selectedHours());
  }

  ngAfterViewInit(): void {
    this.viewReady = true;
    const current = this.data();
    if (current && current.climate.length > 0 && !this.loading() && !this.errorMessage()) {
      this.renderChart(current, this.showHumidity());
    }
  }

  protected selectTimeframe(hours: HistoryTimeframeHours): void {
    if (this.selectedHours() === hours && !this.errorMessage()) {
      return;
    }
    this.selectedHours.set(hours);
    this.loadHistory(hours);
  }

  protected toggleHumidity(): void {
    this.showHumidity.update((value) => !value);
  }

  protected retry(): void {
    this.loadHistory(this.selectedHours());
  }

  private loadHistory(hours: HistoryTimeframeHours): void {
    const seq = ++this.requestSeq;
    this.loading.set(true);
    this.errorMessage.set(null);

    this.http.get<unknown>('/api/history', { params: { hours: String(hours) } }).subscribe({
      next: (raw) => {
        if (seq !== this.requestSeq) {
          return;
        }
        if (!isValidHistoryResponse(raw)) {
          this.logger.warn('history', 'invalid_history_payload', { hours });
          this.data.set(null);
          this.errorMessage.set('Verlaufsdaten konnten nicht gelesen werden.');
          this.loading.set(false);
          return;
        }
        this.data.set(raw);
        this.loading.set(false);
      },
      error: (err: unknown) => {
        if (seq !== this.requestSeq) {
          return;
        }
        const status = err instanceof HttpErrorResponse ? err.status : 0;
        this.logger.error('history', 'history_fetch_failed', { hours, status });
        this.data.set(null);
        if (status === 403) {
          this.errorMessage.set('Keine Berechtigung für den Klimaverlauf.');
        } else {
          this.errorMessage.set('Verlaufsdaten konnten nicht geladen werden.');
        }
        this.loading.set(false);
      },
    });
  }

  private resolveWindowEnd(response: HistoryResponseDTO): number {
    const timestamps = [
      ...response.climate.map((p) => Date.parse(p.recordedAt)),
      ...response.switches.map((p) => Date.parse(p.recordedAt)),
    ].filter((ts) => Number.isFinite(ts));
    if (timestamps.length === 0) {
      return Date.now();
    }
    return Math.max(...timestamps);
  }

  private renderChart(response: HistoryResponseDTO, showHumidity: boolean): void {
    const canvas = this.canvasRef?.nativeElement;
    if (!canvas) {
      return;
    }

    let ctx: CanvasRenderingContext2D | null = null;
    try {
      ctx = canvas.getContext('2d');
    } catch {
      ctx = null;
    }
    if (!ctx) {
      return;
    }

    this.destroyChart();

    const styles = getComputedStyle(document.documentElement);
    const isDark = this.theme.isDark();
    const tempColor =
      styles.getPropertyValue('--danger').trim() || (isDark ? '#ff453a' : '#ff3b30');
    const humidityColor =
      styles.getPropertyValue('--accent').trim() || (isDark ? '#0a84ff' : '#007aff');
    const textMuted =
      styles.getPropertyValue('--text-muted').trim() || (isDark ? '#98989d' : '#6e6e73');
    const borderColor =
      styles.getPropertyValue('--border').trim() ||
      (isDark ? 'rgba(235, 235, 245, 0.14)' : 'rgba(60, 60, 67, 0.14)');
    const tooltipBg = isDark ? 'rgba(28, 28, 30, 0.94)' : 'rgba(255, 255, 255, 0.96)';
    const tooltipText =
      styles.getPropertyValue('--text').trim() || (isDark ? '#f5f5f7' : '#1c1c1e');
    const heatingBandColor = isDark ? 'rgba(255, 159, 10, 0.18)' : 'rgba(255, 149, 0, 0.14)';

    const windowEndMs = this.resolveWindowEnd(response);
    const windowStartMs = windowEndMs - response.hours * 3_600_000;
    const intervals = buildHeatingIntervals(response.switches, windowStartMs, windowEndMs);

    const tempPoints = response.climate.map((point) => ({
      x: Date.parse(point.recordedAt),
      y: point.temperature,
    }));

    const datasets: Array<{
      label: string;
      data: Array<{ x: number; y: number | null }>;
      borderColor: string;
      backgroundColor: string;
      yAxisID: string;
      tension: number;
      borderWidth: number;
      pointRadius: number;
      pointHoverRadius: number;
      spanGaps: boolean;
      fill: boolean;
      borderDash?: number[];
    }> = [
      {
        label: 'Temperatur (°C)',
        data: tempPoints,
        borderColor: tempColor,
        backgroundColor: isDark ? 'rgba(255, 69, 58, 0.12)' : 'rgba(255, 59, 48, 0.08)',
        yAxisID: 'y',
        tension: 0.32,
        borderWidth: 2.5,
        pointRadius: 0,
        pointHoverRadius: 5,
        spanGaps: true,
        fill: true,
      },
    ];

    if (showHumidity) {
      datasets.push({
        label: 'Luftfeuchte (%)',
        data: response.climate.map((point) => ({
          x: Date.parse(point.recordedAt),
          y: point.humidity,
        })),
        borderColor: humidityColor,
        backgroundColor: 'transparent',
        yAxisID: 'yHumidity',
        tension: 0.32,
        borderWidth: 2,
        pointRadius: 0,
        pointHoverRadius: 4,
        spanGaps: true,
        fill: false,
        borderDash: [4, 4],
      });
    }

    const isSingleDay = response.hours <= 24;

    this.chart = new Chart(ctx, {
      type: 'line',
      data: { datasets },
      plugins: [createHeatingBandsPlugin({ intervals, fillColor: heatingBandColor })],
      options: {
        responsive: true,
        maintainAspectRatio: false,
        interaction: {
          mode: 'index',
          intersect: false,
        },
        plugins: {
          legend: {
            display: showHumidity,
            position: 'bottom',
            labels: {
              color: textMuted,
              boxWidth: 12,
              usePointStyle: true,
            },
          },
          tooltip: {
            backgroundColor: tooltipBg,
            titleColor: tooltipText,
            bodyColor: tooltipText,
            borderColor,
            borderWidth: 1,
            padding: 10,
            cornerRadius: 12,
            callbacks: {
              label(context) {
                const value = context.parsed.y;
                if (value === null || !Number.isFinite(value)) {
                  return '';
                }
                if (context.dataset.yAxisID === 'yHumidity') {
                  return `Luftfeuchte: ${Math.round(value)} %`;
                }
                return `Temperatur: ${value.toFixed(1).replace('.', ',')} °C`;
              },
            },
          },
        },
        scales: {
          x: {
            type: 'time',
            adapters: {
              date: {
                locale: de,
              },
            },
            time: {
              unit: isSingleDay ? 'hour' : 'day',
              displayFormats: {
                hour: 'HH:mm',
                day: 'dd.MM',
              },
              tooltipFormat: 'dd.MM.yyyy, HH:mm',
            },
            grid: {
              display: false,
            },
            ticks: {
              color: textMuted,
              maxRotation: 0,
              autoSkipPadding: 14,
            },
          },
          y: {
            position: 'left',
            grid: {
              color: borderColor,
            },
            ticks: {
              color: textMuted,
              maxTicksLimit: 7,
              callback(value) {
                return formatTempAxisTick(value);
              },
            },
          },
          yHumidity: {
            display: showHumidity,
            position: 'right',
            min: 0,
            max: 100,
            grid: {
              drawOnChartArea: false,
            },
            ticks: {
              color: humidityColor,
              callback(value) {
                return `${value}%`;
              },
            },
          },
        },
      },
    });
  }

  private destroyChart(): void {
    if (this.chart) {
      this.chart.destroy();
      this.chart = null;
    }
  }
}
