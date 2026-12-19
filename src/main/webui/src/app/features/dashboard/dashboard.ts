import { Component, computed, inject } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import {
  AlertCircle,
  ArrowDownRight,
  ArrowRight,
  ArrowUpRight,
  Battery,
  BatteryLow,
  Beer,
  ChevronRight,
  Clock,
  Droplets,
  Flame,
  History,
  LucideAngularModule,
  Minus,
  Plus,
  Power,
  TabletSmartphone,
  Thermometer,
  Timer,
  Wallet,
} from 'lucide-angular';
import { HEATING_BOUNDS } from '../../core/api.models';
import { AuthService } from '../../core/auth.service';
import { SmarthomeService } from '../../core/smarthome.service';
import { ToastService } from '../../core/toast.service';
import {
  ZBadgeComponent,
  ZButtonComponent,
  ZCardComponent,
  ZSeparatorComponent,
  ZSkeletonComponent,
  ZSwitchComponent,
} from '../../shared/components';

export const TARGET_MIN_C = HEATING_BOUNDS.minTargetC;
export const TARGET_MAX_C = HEATING_BOUNDS.maxTargetC;
export const TARGET_STEP_C = 0.5;
export const TIMER_MAX_HOURS = 12;
export const TIMER_MAX_SECONDS = HEATING_BOUNDS.maxTimerSeconds;
export const LOW_BATTERY_THRESHOLD = 20;

export type LinkStatus = 'online' | 'offline' | 'error';
export type HeatingState = 'on' | 'standby' | 'off' | 'offline';

export function formatTemperature(value: number | null): string {
  if (value === null || !Number.isFinite(value)) {
    return '--.- °C';
  }
  return `${value.toFixed(1).replace('.', ',')} °C`;
}

export function formatDelta(value: number | null): string {
  const safe = value !== null && Number.isFinite(value) ? value : 0.5;
  return `±${safe.toFixed(1).replace('.', ',')} °C`;
}

export function clampTargetTemperature(value: number): number {
  if (!Number.isFinite(value)) {
    return TARGET_MIN_C;
  }
  const rounded = Math.round(value * 2) / 2;
  return Math.min(TARGET_MAX_C, Math.max(TARGET_MIN_C, rounded));
}

export function formatTimer(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) {
    return 'TIMER: AUS';
  }
  const totalMinutes = Math.ceil(seconds / 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `TIMER: ${String(hours).padStart(2, '0')}:${String(minutes).padStart(2, '0')}`;
}

@Component({
  selector: 'app-dashboard',
  standalone: true,
  imports: [
    RouterLink,
    LucideAngularModule,
    ZBadgeComponent,
    ZButtonComponent,
    ZCardComponent,
    ZSeparatorComponent,
    ZSkeletonComponent,
    ZSwitchComponent,
  ],
  template: `
    <section class="space-y-5">
      <header class="flex items-end justify-between gap-3">
        <div>
          <h1 class="text-[28px] font-bold tracking-tight text-[var(--text)] leading-tight">
            {{ auth.barName() }}
          </h1>
          <p class="mt-0.5 text-[14px] text-[var(--text-muted)]">Raumklima &amp; Heizung</p>
        </div>

        <span
          data-testid="link-status"
          class="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1 text-[11px] font-semibold tracking-wide"
          [class.text-[var(--success)]]="linkStatus() === 'online'"
          [class.text-[var(--danger)]]="linkStatus() === 'error'"
          [class.text-[var(--text-muted)]]="linkStatus() === 'offline'"
        >
          <span
            class="h-2 w-2 rounded-full"
            [class.bg-[var(--success)]]="linkStatus() === 'online'"
            [class.bg-[var(--danger)]]="linkStatus() === 'error'"
            [class.bg-[var(--text-muted)]]="linkStatus() === 'offline'"
          ></span>
          {{ linkStatusLabel() }}
        </span>
      </header>

      <div class="grid grid-cols-1 gap-4 md:grid-cols-2">
        <!-- Climate Hero Card -->
        <z-card
          data-testid="climate-card"
          [attr.role]="canControlSmarthome() ? 'link' : null"
          [attr.tabindex]="canControlSmarthome() ? '0' : null"
          [attr.aria-label]="canControlSmarthome() ? 'Temperaturverlauf öffnen' : null"
          [class]="climateCardClass()"
          (click)="onClimateCardActivate()"
          (keydown.enter)="onClimateCardActivate()"
          (keydown.space)="onClimateCardSpace($event)"
        >
          <div class="flex h-full flex-col justify-between gap-5">
            <div class="flex items-center justify-between gap-2">
              <div class="flex items-center gap-2 text-[var(--text-muted)]">
                <div
                  class="flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--danger-soft)] text-[var(--danger)]"
                >
                  <lucide-icon [img]="thermometerIcon" [size]="18" />
                </div>
                <span class="text-[14px] font-semibold text-[var(--text)]">Klima</span>
              </div>

              @if (canControlSmarthome()) {
                <span
                  class="inline-flex items-center gap-1 text-[12px] font-medium text-[var(--text-muted)]"
                >
                  <lucide-icon [img]="historyIcon" [size]="14" />
                  Verlauf
                  <lucide-icon [img]="chevronRightIcon" [size]="14" />
                </span>
              }
            </div>

            @if (isLoading()) {
              <div class="space-y-3 py-2">
                <z-skeleton class="h-14 w-44" />
                <div class="flex gap-2">
                  <z-skeleton class="h-6 w-20 rounded-full" />
                  <z-skeleton class="h-6 w-20 rounded-full" />
                </div>
              </div>
            } @else {
              <div class="space-y-4">
                <div class="flex flex-wrap items-baseline gap-3">
                  <p
                    data-testid="climate-temperature"
                    class="tabular-nums text-[52px] font-bold tracking-tight text-[var(--text)] leading-none"
                  >
                    {{ formattedTemperature() }}
                  </p>

                  <span
                    data-testid="trend-pill"
                    class="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12px] font-semibold"
                    [class]="trendPillClass()"
                  >
                    <lucide-icon [img]="trendIcon()" [size]="14" />
                    {{ trendGlyph() }} {{ trendLabel() }}
                  </span>
                </div>

                <div class="flex flex-wrap items-center gap-2">
                  <z-badge variant="secondary" class="tabular-nums px-3 py-1 text-[13px]">
                    <lucide-icon [img]="dropletsIcon" [size]="14" class="text-[var(--accent)]" />
                    {{ formattedHumidity() }}
                  </z-badge>

                  <z-badge
                    data-testid="battery-badge"
                    [attr.data-low-battery]="isLowBattery() ? 'true' : 'false'"
                    [variant]="isLowBattery() ? 'destructive' : 'secondary'"
                    class="tabular-nums px-3 py-1 text-[13px]"
                  >
                    <lucide-icon [img]="batteryIcon()" [size]="14" />
                    {{ formattedBattery() }}
                  </z-badge>
                </div>
              </div>
            }

            <div class="flex items-center justify-between text-[12px] text-[var(--text-muted)]">
              <span>
                @if (isLowBattery()) {
                  Batterie schwach – bitte wechseln
                } @else {
                  Sensor in der Bar
                }
              </span>
              @if (canControlSmarthome()) {
                <span>14-Tage-Ansicht</span>
              }
            </div>
          </div>
        </z-card>

        <!-- Heating Hero Card -->
        <z-card class="flex flex-col justify-between gap-4">
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-2">
              <div
                class="flex h-8 w-8 items-center justify-center rounded-xl transition-colors"
                [class]="heatingIconBoxClass()"
              >
                <lucide-icon [img]="flameIcon" [size]="18" />
              </div>
              <span class="text-[14px] font-semibold text-[var(--text)]">Heizung</span>
            </div>

            <z-badge [variant]="heatingBadgeVariant()" class="font-semibold tracking-wide">
              {{ heatingStatusLabel() }}
            </z-badge>
          </div>

          @if (isLoading()) {
            <div class="space-y-3 py-2">
              <z-skeleton class="h-12 w-full" />
              <z-skeleton class="h-11 w-full" />
              <z-skeleton class="h-11 w-full" />
            </div>
          } @else if (canControlSmarthome()) {
            <div data-testid="heating-controls" class="space-y-4">
              @if (smarthome.lastError(); as err) {
                <div
                  role="alert"
                  class="flex items-start gap-2 rounded-xl border border-[var(--danger)]/30 bg-[var(--danger-soft)] px-3 py-2 text-[12px] font-medium text-[var(--danger)]"
                >
                  <lucide-icon [img]="alertIcon" [size]="15" class="mt-0.5 shrink-0" />
                  <span class="min-w-0 break-words">{{ err }}</span>
                </div>
              }

              <button
                data-testid="power-button"
                type="button"
                (click)="onTogglePower()"
                class="flex w-full min-h-[52px] items-center justify-center gap-2.5 rounded-2xl px-4 text-[15px] font-semibold tracking-wide transition-all duration-150 active:scale-[0.98] cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--surface)]"
                [class]="powerButtonClass()"
              >
                <lucide-icon [img]="powerIcon" [size]="19" />
                <span>{{ heatingStatusLabel() }}</span>
              </button>

              <!-- Auto + Target Stepper -->
              <div class="flex flex-col gap-3 rounded-2xl bg-[var(--surface-muted)] p-3">
                <div class="flex items-center justify-between gap-3">
                  <div class="flex items-center gap-2">
                    <span class="text-[13px] font-semibold text-[var(--text)]">AUTO</span>
                    <z-badge variant="outline" class="tabular-nums">
                      {{ formattedHysteresis() }}
                    </z-badge>
                  </div>
                  <z-switch
                    [checked]="smarthome.autoEnabled()"
                    (checkedChange)="onAutoToggle($event)"
                    ariaLabel="Automatikmodus umschalten"
                  />
                </div>

                <z-separator />

                <div class="flex items-center justify-between gap-2">
                  <span class="text-[13px] font-medium text-[var(--text-muted)]">Soll</span>
                  <div class="flex items-center gap-2">
                    <button
                      z-button
                      data-testid="target-minus"
                      type="button"
                      variant="secondary"
                      size="icon"
                      aria-label="Solltemperatur senken"
                      class="h-10 w-10 min-h-[40px] min-w-[40px] bg-[var(--surface)]"
                      [disabled]="atTargetMin()"
                      (click)="onAdjustTarget(-targetStep)"
                    >
                      <lucide-icon [img]="minusIcon" [size]="18" />
                    </button>

                    <span
                      data-testid="target-value"
                      class="tabular-nums min-w-[78px] text-center text-[18px] font-semibold text-[var(--text)]"
                    >
                      {{ formattedTarget() }}
                    </span>

                    <button
                      z-button
                      data-testid="target-plus"
                      type="button"
                      variant="secondary"
                      size="icon"
                      aria-label="Solltemperatur erhöhen"
                      class="h-10 w-10 min-h-[40px] min-w-[40px] bg-[var(--surface)]"
                      [disabled]="atTargetMax()"
                      (click)="onAdjustTarget(targetStep)"
                    >
                      <lucide-icon [img]="plusIcon" [size]="18" />
                    </button>
                  </div>
                </div>
              </div>

              <!-- Countdown Timer Row -->
              <div
                class="flex items-center justify-between gap-2 rounded-2xl bg-[var(--surface-muted)] px-3 py-2.5"
              >
                <div class="flex items-center gap-2 min-w-0">
                  <lucide-icon
                    [img]="timerIcon"
                    [size]="16"
                    class="shrink-0"
                    [class.text-[var(--accent)]]="smarthome.timerRemainingSeconds() > 0"
                    [class.text-[var(--text-muted)]]="smarthome.timerRemainingSeconds() <= 0"
                  />
                  <span
                    data-testid="timer-label"
                    class="tabular-nums truncate text-[13px] font-semibold text-[var(--text)]"
                  >
                    {{ formattedTimer() }}
                  </span>
                </div>

                <div class="flex items-center gap-1.5 shrink-0">
                  <button
                    z-button
                    data-testid="timer-minus"
                    type="button"
                    variant="secondary"
                    size="sm"
                    aria-label="Timer um 1 Stunde verringern"
                    class="bg-[var(--surface)] px-2.5 tabular-nums"
                    [disabled]="atTimerMin()"
                    (click)="onAdjustTimer(-1)"
                  >
                    -1h
                  </button>
                  <button
                    z-button
                    data-testid="timer-plus"
                    type="button"
                    variant="secondary"
                    size="sm"
                    aria-label="Timer um 1 Stunde erhöhen"
                    class="bg-[var(--surface)] px-2.5 tabular-nums"
                    [disabled]="atTimerMax()"
                    (click)="onAdjustTimer(1)"
                  >
                    +1h
                  </button>
                </div>
              </div>
            </div>
          } @else {
            <!-- Read-only Heating Status for non-smarthome members -->
            <div class="flex flex-1 flex-col justify-center gap-3 py-3">
              <div
                data-testid="heating-readonly-status"
                class="flex items-center justify-between rounded-2xl bg-[var(--surface-muted)] px-4 py-3.5"
              >
                <span class="text-[14px] font-medium text-[var(--text-muted)]">Status</span>
                <span
                  class="text-[15px] font-bold tracking-wide"
                  [class.text-[var(--success)]]="heatingState() === 'on'"
                  [class.text-[var(--warning)]]="heatingState() === 'standby'"
                  [class.text-[var(--text-muted)]]="
                    heatingState() === 'off' || heatingState() === 'offline'
                  "
                >
                  {{ heatingStatusLabel() }}
                </span>
              </div>

              @if (smarthome.targetTemperature() !== null) {
                <div class="flex items-center justify-between px-1 text-[13px]">
                  <span class="text-[var(--text-muted)]">Solltemperatur</span>
                  <span class="tabular-nums font-semibold text-[var(--text)]">
                    {{ formattedTarget() }}
                  </span>
                </div>
              }
            </div>
          }

          @if (smarthome.shutdownTime(); as shutdownTime) {
            <div class="flex items-center gap-1.5 border-t border-[var(--border)] pt-3 text-[12px] text-[var(--text-muted)]">
              <lucide-icon [img]="clockIcon" [size]="13" />
              <span class="tabular-nums">Auto-Aus {{ shutdownTime }}</span>
            </div>
          }
        </z-card>
      </div>

      <!-- Quick Actions Strip -->
      @if (hasAnyQuickAction()) {
        <section aria-label="Schnellzugriff" class="space-y-2.5">
          <h2 class="px-1 text-[13px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Schnellzugriff
          </h2>
          <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
            @if (canBookDrinks()) {
              <a
                data-testid="quick-action-drinks"
                routerLink="/drinks"
                class="group hig-card flex min-h-[60px] items-center justify-between gap-3 px-4 py-3 transition-all hover:bg-[var(--surface-muted)] active:scale-[0.99]"
              >
                <div class="flex items-center gap-3 min-w-0">
                  <div
                    class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]"
                  >
                    <lucide-icon [img]="beerIcon" [size]="19" />
                  </div>
                  <span class="truncate text-[15px] font-semibold text-[var(--text)]">
                    Getränk buchen
                  </span>
                </div>
                <lucide-icon
                  [img]="chevronRightIcon"
                  [size]="18"
                  class="shrink-0 text-[var(--text-muted)] transition-transform group-hover:translate-x-0.5"
                />
              </a>
            }

            @if (canOpenKiosk()) {
              <a
                data-testid="quick-action-kiosk"
                routerLink="/kiosk"
                class="group hig-card flex min-h-[60px] items-center justify-between gap-3 px-4 py-3 transition-all hover:bg-[var(--surface-muted)] active:scale-[0.99]"
              >
                <div class="flex items-center gap-3 min-w-0">
                  <div
                    class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--warning-soft)] text-[var(--warning)]"
                  >
                    <lucide-icon [img]="kioskIcon" [size]="19" />
                  </div>
                  <span class="truncate text-[15px] font-semibold text-[var(--text)]">
                    Kiosk starten
                  </span>
                </div>
                <lucide-icon
                  [img]="chevronRightIcon"
                  [size]="18"
                  class="shrink-0 text-[var(--text-muted)] transition-transform group-hover:translate-x-0.5"
                />
              </a>
            }

            @if (canViewAccount()) {
              <a
                data-testid="quick-action-account"
                routerLink="/account"
                class="group hig-card flex min-h-[60px] items-center justify-between gap-3 px-4 py-3 transition-all hover:bg-[var(--surface-muted)] active:scale-[0.99]"
              >
                <div class="flex items-center gap-3 min-w-0">
                  <div
                    class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--success-soft)] text-[var(--success)]"
                  >
                    <lucide-icon [img]="walletIcon" [size]="19" />
                  </div>
                  <span class="truncate text-[15px] font-semibold text-[var(--text)]">
                    Mein Konto
                  </span>
                </div>
                <lucide-icon
                  [img]="chevronRightIcon"
                  [size]="18"
                  class="shrink-0 text-[var(--text-muted)] transition-transform group-hover:translate-x-0.5"
                />
              </a>
            }
          </div>
        </section>
      }
    </section>
  `,
})
export class DashboardComponent {
  protected readonly auth = inject(AuthService);
  protected readonly smarthome = inject(SmarthomeService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);

  protected readonly targetStep = TARGET_STEP_C;

  // Lucide icons
  protected readonly thermometerIcon = Thermometer;
  protected readonly dropletsIcon = Droplets;
  protected readonly flameIcon = Flame;
  protected readonly powerIcon = Power;
  protected readonly minusIcon = Minus;
  protected readonly plusIcon = Plus;
  protected readonly timerIcon = Timer;
  protected readonly clockIcon = Clock;
  protected readonly historyIcon = History;
  protected readonly chevronRightIcon = ChevronRight;
  protected readonly beerIcon = Beer;
  protected readonly kioskIcon = TabletSmartphone;
  protected readonly walletIcon = Wallet;
  protected readonly alertIcon = AlertCircle;

  protected readonly canControlSmarthome = computed(() =>
    this.auth.hasAnyRole('smarthome', 'admin'),
  );
  protected readonly canBookDrinks = computed(() =>
    this.auth.hasAnyRole('member', 'treasurer', 'admin'),
  );
  protected readonly canOpenKiosk = computed(() =>
    this.auth.hasAnyRole('member', 'kiosk', 'admin'),
  );
  protected readonly canViewAccount = computed(() =>
    this.auth.hasAnyRole('member', 'treasurer', 'admin'),
  );
  protected readonly hasAnyQuickAction = computed(
    () => this.canBookDrinks() || this.canOpenKiosk() || this.canViewAccount(),
  );

  protected readonly isLoading = computed(
    () => this.smarthome.snapshot() === null && this.smarthome.connectionState() === 'connecting',
  );

  protected readonly linkStatus = computed<LinkStatus>(() => {
    if (this.smarthome.lastError()) {
      return 'error';
    }
    if (this.smarthome.connected() && this.smarthome.relayOnline()) {
      return 'online';
    }
    return 'offline';
  });

  protected readonly linkStatusLabel = computed(() => {
    switch (this.linkStatus()) {
      case 'online':
        return 'ONLINE';
      case 'error':
        return 'FEHLER';
      default:
        return 'OFFLINE';
    }
  });

  protected readonly formattedTemperature = computed(() =>
    formatTemperature(this.smarthome.temperature()),
  );

  protected readonly formattedHumidity = computed(() => {
    const value = this.smarthome.humidity();
    return value !== null && Number.isFinite(value) ? `${Math.round(value)} %` : '-- %';
  });

  protected readonly formattedBattery = computed(() => {
    const value = this.smarthome.battery();
    return value !== null && Number.isFinite(value) ? `${Math.round(value)} %` : '-- %';
  });

  protected readonly isLowBattery = computed(() => {
    const value = this.smarthome.battery();
    return value !== null && Number.isFinite(value) && value < LOW_BATTERY_THRESHOLD;
  });

  protected readonly batteryIcon = computed(() => (this.isLowBattery() ? BatteryLow : Battery));

  protected readonly trendIcon = computed(() => {
    switch (this.smarthome.trend()) {
      case 'warmer':
        return ArrowUpRight;
      case 'colder':
        return ArrowDownRight;
      default:
        return ArrowRight;
    }
  });

  protected readonly trendGlyph = computed(() => {
    switch (this.smarthome.trend()) {
      case 'warmer':
        return '↑';
      case 'colder':
        return '↓';
      default:
        return '–';
    }
  });

  protected readonly trendLabel = computed(() => {
    switch (this.smarthome.trend()) {
      case 'warmer':
        return 'Wärmer';
      case 'colder':
        return 'Kälter';
      default:
        return 'Stabil';
    }
  });

  protected readonly trendPillClass = computed(() => {
    switch (this.smarthome.trend()) {
      case 'warmer':
        return 'bg-[var(--danger-soft)] text-[var(--danger)]';
      case 'colder':
        return 'bg-[var(--accent-soft)] text-[var(--accent)]';
      default:
        return 'bg-[var(--surface-muted)] text-[var(--text-muted)]';
    }
  });

  protected readonly climateCardClass = computed(() =>
    this.canControlSmarthome()
      ? 'cursor-pointer transition-all hover:bg-[var(--surface-muted)]/40 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]'
      : '',
  );

  protected readonly heatingState = computed<HeatingState>(() => {
    if (!this.smarthome.relayOnline()) {
      return 'offline';
    }
    if (this.smarthome.relayOn()) {
      return 'on';
    }
    if (this.smarthome.autoEnabled()) {
      return 'standby';
    }
    return 'off';
  });

  protected readonly heatingStatusLabel = computed(() => {
    switch (this.heatingState()) {
      case 'on':
        return 'HEIZUNG AN';
      case 'standby':
        return 'STANDBY';
      case 'offline':
        return 'OFFLINE';
      default:
        return 'HEIZUNG AUS';
    }
  });

  protected readonly heatingBadgeVariant = computed(() => {
    switch (this.heatingState()) {
      case 'on':
        return 'success' as const;
      case 'standby':
        return 'warning' as const;
      default:
        return 'secondary' as const;
    }
  });

  protected readonly heatingIconBoxClass = computed(() => {
    switch (this.heatingState()) {
      case 'on':
        return 'bg-[var(--success-soft)] text-[var(--success)]';
      case 'standby':
        return 'bg-[var(--warning-soft)] text-[var(--warning)]';
      default:
        return 'bg-[var(--surface-muted)] text-[var(--text-muted)]';
    }
  });

  protected readonly powerButtonClass = computed(() => {
    switch (this.heatingState()) {
      case 'on':
        return 'bg-[var(--success)] text-white shadow-sm hover:opacity-95';
      case 'standby':
        return 'bg-[var(--warning-soft)] text-[var(--warning)] border border-[var(--warning)]/30 hover:opacity-90';
      case 'offline':
        return 'bg-[var(--surface-muted)] text-[var(--text-muted)] border border-[var(--border)]';
      default:
        return 'bg-[var(--surface-muted)] text-[var(--text)] border border-[var(--border)] hover:opacity-90';
    }
  });

  protected readonly effectiveTarget = computed(() =>
    clampTargetTemperature(this.smarthome.targetTemperature() ?? 21),
  );

  protected readonly formattedTarget = computed(() => formatTemperature(this.effectiveTarget()));

  protected readonly formattedHysteresis = computed(() =>
    formatDelta(this.smarthome.hysteresisC()),
  );

  protected readonly atTargetMin = computed(() => this.effectiveTarget() <= TARGET_MIN_C);
  protected readonly atTargetMax = computed(() => this.effectiveTarget() >= TARGET_MAX_C);

  protected readonly formattedTimer = computed(() =>
    formatTimer(this.smarthome.timerRemainingSeconds()),
  );

  protected readonly atTimerMin = computed(() => this.smarthome.timerRemainingSeconds() <= 0);
  protected readonly atTimerMax = computed(
    () => this.smarthome.timerRemainingSeconds() >= TIMER_MAX_SECONDS,
  );

  protected onClimateCardActivate(): void {
    if (!this.canControlSmarthome()) {
      return;
    }
    void this.router.navigateByUrl('/history');
  }

  protected onClimateCardSpace(event: Event): void {
    if (!this.canControlSmarthome()) {
      return;
    }
    event.preventDefault();
    void this.router.navigateByUrl('/history');
  }

  protected onTogglePower(): void {
    const sent = this.smarthome.toggle();
    if (!sent && !this.smarthome.relayOnline()) {
      this.toast.warning('Heizung ist aktuell offline.');
    }
  }

  protected onAutoToggle(enabled: boolean): void {
    const sent = this.smarthome.setAuto(enabled);
    if (!sent && !this.smarthome.relayOnline()) {
      this.toast.warning('Automatikmodus konnte nicht geändert werden.');
    }
  }

  protected onAdjustTarget(step: number): void {
    const current = this.effectiveTarget();
    const clampedNext = clampTargetTemperature(current + step);
    const delta = Math.round((clampedNext - current) * 10) / 10;
    if (delta === 0) {
      return;
    }
    const sent = this.smarthome.adjustTarget(delta);
    if (!sent && !this.smarthome.relayOnline()) {
      this.toast.warning('Solltemperatur konnte nicht gesendet werden.');
    }
  }

  protected onAdjustTimer(deltaHours: number): void {
    const seconds = this.smarthome.timerRemainingSeconds();
    if ((deltaHours < 0 && seconds <= 0) || (deltaHours > 0 && seconds >= TIMER_MAX_SECONDS)) {
      return;
    }
    const sent = this.smarthome.adjustTimer(deltaHours);
    if (!sent && !this.smarthome.relayOnline()) {
      this.toast.warning('Timer konnte nicht geändert werden.');
    }
  }
}
