import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { signal } from '@angular/core';
import { type ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppRole, DeviceSnapshotDto, TempTrend } from '../../core/api.models';
import { AuthService } from '../../core/auth.service';
import { SmarthomeService, type WsConnectionState } from '../../core/smarthome.service';
import { ToastService } from '../../core/toast.service';
import {
  clampTargetTemperature,
  DashboardComponent,
  formatTemperature,
  formatTimer,
} from './dashboard';

function makeSnapshot(overrides: Partial<DeviceSnapshotDto> = {}): DeviceSnapshotDto {
  return {
    type: 'snapshot',
    relayOnline: true,
    relayOn: false,
    lastError: null,
    temperature: 21.4,
    humidity: 48,
    battery: 87,
    trend: 'stable',
    autoEnabled: false,
    targetTemperature: 21,
    hysteresisC: 0.5,
    timerRemainingSeconds: 0,
    timerActive: false,
    shutdownTime: '03:00',
    updatedAt: '2026-12-19T13:00:00Z',
    ...overrides,
  };
}

interface MockSmarthome {
  connectionState: ReturnType<typeof signal<WsConnectionState>>;
  snapshot: ReturnType<typeof signal<DeviceSnapshotDto | null>>;
  connected: ReturnType<typeof signal<boolean>>;
  temperature: ReturnType<typeof signal<number | null>>;
  humidity: ReturnType<typeof signal<number | null>>;
  battery: ReturnType<typeof signal<number | null>>;
  trend: ReturnType<typeof signal<TempTrend>>;
  relayOnline: ReturnType<typeof signal<boolean>>;
  relayOn: ReturnType<typeof signal<boolean>>;
  autoEnabled: ReturnType<typeof signal<boolean>>;
  targetTemperature: ReturnType<typeof signal<number | null>>;
  hysteresisC: ReturnType<typeof signal<number | null>>;
  timerRemainingSeconds: ReturnType<typeof signal<number>>;
  timerActive: ReturnType<typeof signal<boolean>>;
  shutdownTime: ReturnType<typeof signal<string | null>>;
  lastError: ReturnType<typeof signal<string | null>>;
  toggle: ReturnType<typeof vi.fn<() => boolean>>;
  setAuto: ReturnType<typeof vi.fn<(enabled: boolean) => boolean>>;
  adjustTarget: ReturnType<typeof vi.fn<(delta: number) => boolean>>;
  adjustTimer: ReturnType<typeof vi.fn<(deltaHours: number) => boolean>>;
  setSnapshot(snap: DeviceSnapshotDto | null, connected?: boolean): void;
}

function createMockSmarthome(initial: DeviceSnapshotDto | null = makeSnapshot()): MockSmarthome {
  const connectionState = signal<WsConnectionState>('connected');
  const snapshot = signal<DeviceSnapshotDto | null>(initial);
  const connected = signal<boolean>(true);
  const temperature = signal<number | null>(initial?.temperature ?? null);
  const humidity = signal<number | null>(initial?.humidity ?? null);
  const battery = signal<number | null>(initial?.battery ?? null);
  const trend = signal<TempTrend>(initial?.trend ?? 'stable');
  const relayOnline = signal<boolean>(initial?.relayOnline ?? false);
  const relayOn = signal<boolean>(initial?.relayOn ?? false);
  const autoEnabled = signal<boolean>(initial?.autoEnabled ?? false);
  const targetTemperature = signal<number | null>(initial?.targetTemperature ?? null);
  const hysteresisC = signal<number | null>(initial?.hysteresisC ?? null);
  const timerRemainingSeconds = signal<number>(initial?.timerRemainingSeconds ?? 0);
  const timerActive = signal<boolean>(initial?.timerActive ?? false);
  const shutdownTime = signal<string | null>(initial?.shutdownTime ?? null);
  const lastError = signal<string | null>(initial?.lastError ?? null);

  return {
    connectionState,
    snapshot,
    connected,
    temperature,
    humidity,
    battery,
    trend,
    relayOnline,
    relayOn,
    autoEnabled,
    targetTemperature,
    hysteresisC,
    timerRemainingSeconds,
    timerActive,
    shutdownTime,
    lastError,
    toggle: vi.fn(() => true),
    setAuto: vi.fn(() => true),
    adjustTarget: vi.fn(() => true),
    adjustTimer: vi.fn(() => true),
    setSnapshot(snap: DeviceSnapshotDto | null, isConnected = true) {
      snapshot.set(snap);
      connected.set(isConnected);
      connectionState.set(isConnected ? 'connected' : 'disconnected');
      temperature.set(snap?.temperature ?? null);
      humidity.set(snap?.humidity ?? null);
      battery.set(snap?.battery ?? null);
      trend.set(snap?.trend ?? 'stable');
      relayOnline.set(snap?.relayOnline ?? false);
      relayOn.set(snap?.relayOn ?? false);
      autoEnabled.set(snap?.autoEnabled ?? false);
      targetTemperature.set(snap?.targetTemperature ?? null);
      hysteresisC.set(snap?.hysteresisC ?? null);
      timerRemainingSeconds.set(snap?.timerRemainingSeconds ?? 0);
      timerActive.set(snap?.timerActive ?? false);
      shutdownTime.set(snap?.shutdownTime ?? null);
      lastError.set(snap?.lastError ?? null);
    },
  };
}

describe('Dashboard helpers', () => {
  it('formats temperatures with German comma or fallback placeholder', () => {
    expect(formatTemperature(21.4)).toBe('21,4 °C');
    expect(formatTemperature(21)).toBe('21,0 °C');
    expect(formatTemperature(null)).toBe('--.- °C');
    expect(formatTemperature(Number.NaN)).toBe('--.- °C');
  });

  it('clamps target temperature strictly within 10.0 to 30.0 °C in 0.5 °C steps', () => {
    expect(clampTargetTemperature(5)).toBe(10);
    expect(clampTargetTemperature(10)).toBe(10);
    expect(clampTargetTemperature(21.3)).toBe(21.5);
    expect(clampTargetTemperature(30)).toBe(30);
    expect(clampTargetTemperature(42)).toBe(30);
    expect(clampTargetTemperature(Number.NaN)).toBe(10);
  });

  it('formats countdown timer values cleanly', () => {
    expect(formatTimer(0)).toBe('TIMER: AUS');
    expect(formatTimer(-10)).toBe('TIMER: AUS');
    expect(formatTimer(Number.NaN)).toBe('TIMER: AUS');
    expect(formatTimer(1)).toBe('TIMER: 00:01');
    expect(formatTimer(5400)).toBe('TIMER: 01:30');
    expect(formatTimer(43200)).toBe('TIMER: 12:00');
  });
});

describe('DashboardComponent', () => {
  let fixture: ComponentFixture<DashboardComponent>;
  let auth: AuthService;
  let mockSmarthome: MockSmarthome;
  let router: Router;
  let toast: ToastService;

  function setRoles(roles: AppRole[]): void {
    auth.setStateForTesting({
      config: {
        authMode: 'dev',
        zitadelIssuer: '',
        zitadelClientId: '',
        zitadelScope: '',
        barName: 'Bar',
      },
      user: {
        id: 1,
        username: 'user',
        displayName: 'Test User',
        email: null,
        avatarColor: '#007aff',
        active: true,
        roles,
        createdAt: '2026-01-01T00:00:00Z',
      },
      devUserId: 1,
    });
  }

  beforeEach(async () => {
    mockSmarthome = createMockSmarthome(makeSnapshot());
    await TestBed.configureTestingModule({
      imports: [DashboardComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: SmarthomeService, useValue: mockSmarthome },
      ],
    }).compileComponents();

    auth = TestBed.inject(AuthService);
    router = TestBed.inject(Router);
    toast = TestBed.inject(ToastService);
    setRoles(['smarthome']);

    fixture = TestBed.createComponent(DashboardComponent);
    fixture.detectChanges();
  });

  it('renders Übersicht as h1 heading with Raumklima & Heizung subtitle', () => {
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('h1')?.textContent?.trim()).toBe('Übersicht');
    expect(el.textContent).toContain('Raumklima & Heizung');
  });

  it('renders climate values and shows low-battery alert badge below 20%', () => {
    const el: HTMLElement = fixture.nativeElement;
    expect(el.textContent).toContain('21,4 °C');
    expect(el.textContent).toContain('48 %');
    expect(el.textContent).toContain('87 %');
    expect(el.textContent).toContain('ONLINE');

    const batteryOk = el.querySelector('[data-testid="battery-badge"]');
    expect(batteryOk?.getAttribute('data-low-battery')).toBe('false');

    mockSmarthome.setSnapshot(makeSnapshot({ battery: 15, temperature: null, trend: 'warmer' }));
    fixture.detectChanges();

    expect(el.textContent).toContain('--.- °C');
    expect(el.textContent).toContain('15 %');
    const batteryLow = el.querySelector('[data-testid="battery-badge"]');
    expect(batteryLow?.getAttribute('data-low-battery')).toBe('true');
    expect(batteryLow?.className).toContain('danger');
  });

  it('shows trend pill and link status for online, offline, and error states', () => {
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('[data-testid="trend-pill"]')?.textContent).toContain('Stabil');
    expect(el.querySelector('[data-testid="trend-pill"]')?.textContent).not.toContain('–');

    mockSmarthome.setSnapshot(makeSnapshot({ trend: 'colder' }));
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="trend-pill"]')?.textContent).toContain('Kälter');

    mockSmarthome.setSnapshot(makeSnapshot({ trend: 'warmer', relayOnline: false }), false);
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="trend-pill"]')?.textContent).toContain('Wärmer');
    expect(el.querySelector('[data-testid="link-status"]')?.textContent).toContain('OFFLINE');

    mockSmarthome.setSnapshot(makeSnapshot({ lastError: 'Shelly timeout' }));
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="link-status"]')?.textContent).toContain('FEHLER');
    expect(el.textContent).toContain('Shelly timeout');
  });

  it('hides heating controls for plain member and shows read-only status pill', () => {
    setRoles(['member']);
    mockSmarthome.setSnapshot(makeSnapshot({ relayOn: false, autoEnabled: true }));
    fixture.detectChanges();

    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('[data-testid="heating-controls"]')).toBeNull();
    expect(el.querySelector('[data-testid="heating-readonly-status"]')?.textContent).toContain(
      'STANDBY',
    );
    expect(el.querySelector('[data-testid="quick-action-drinks"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="quick-action-kiosk"]')).not.toBeNull();
    expect(el.querySelector('[data-testid="quick-action-account"]')).not.toBeNull();
  });

  it('shows heating controls for smarthome and admin and dispatches service commands', () => {
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('[data-testid="heating-controls"]')).not.toBeNull();
    expect(el.textContent).toContain('Auto-Aus 03:00');
    expect(el.textContent).toContain('TIMER: AUS');

    const powerBtn = el.querySelector('[data-testid="power-button"]') as HTMLButtonElement;
    powerBtn.click();
    expect(mockSmarthome.toggle).toHaveBeenCalledTimes(1);

    const switchBtn = el.querySelector('z-switch button[role="switch"]') as HTMLButtonElement;
    switchBtn.click();
    fixture.detectChanges();
    expect(mockSmarthome.setAuto).toHaveBeenCalledWith(true);

    const targetMinus = el.querySelector('[data-testid="target-minus"]') as HTMLButtonElement;
    const targetPlus = el.querySelector('[data-testid="target-plus"]') as HTMLButtonElement;
    targetMinus.click();
    targetPlus.click();
    expect(mockSmarthome.adjustTarget).toHaveBeenNthCalledWith(1, -0.5);
    expect(mockSmarthome.adjustTarget).toHaveBeenNthCalledWith(2, 0.5);

    const timerPlus = el.querySelector('[data-testid="timer-plus"]') as HTMLButtonElement;
    timerPlus.click();
    expect(mockSmarthome.adjustTimer).toHaveBeenCalledWith(1);

    // Admin also gets full heating controls.
    setRoles(['admin']);
    fixture.detectChanges();
    expect(el.querySelector('[data-testid="heating-controls"]')).not.toBeNull();
  });

  it('disables target stepper and timer buttons at strict bounds', () => {
    const el: HTMLElement = fixture.nativeElement;
    mockSmarthome.setSnapshot(
      makeSnapshot({ targetTemperature: 10, timerRemainingSeconds: 0, timerActive: false }),
    );
    fixture.detectChanges();

    const targetMinus = el.querySelector('[data-testid="target-minus"]') as HTMLButtonElement;
    const timerMinus = el.querySelector('[data-testid="timer-minus"]') as HTMLButtonElement;
    expect(targetMinus.disabled).toBe(true);
    expect(timerMinus.disabled).toBe(true);

    targetMinus.click();
    timerMinus.click();
    expect(mockSmarthome.adjustTarget).not.toHaveBeenCalled();
    expect(mockSmarthome.adjustTimer).not.toHaveBeenCalled();

    mockSmarthome.setSnapshot(
      makeSnapshot({ targetTemperature: 30, timerRemainingSeconds: 43200, timerActive: true }),
    );
    fixture.detectChanges();

    const targetPlus = el.querySelector('[data-testid="target-plus"]') as HTMLButtonElement;
    const timerPlus = el.querySelector('[data-testid="timer-plus"]') as HTMLButtonElement;
    expect(targetPlus.disabled).toBe(true);
    expect(timerPlus.disabled).toBe(true);
    expect(el.textContent).toContain('TIMER: 12:00');
  });

  it('shows toast feedback when toggling while relay is offline', () => {
    mockSmarthome.setSnapshot(makeSnapshot({ relayOnline: false }), true);
    mockSmarthome.toggle.mockReturnValue(false);
    fixture.detectChanges();

    const powerBtn = fixture.nativeElement.querySelector(
      '[data-testid="power-button"]',
    ) as HTMLButtonElement;
    powerBtn.click();
    expect(toast.toasts().length).toBeGreaterThan(0);
    expect(toast.toasts()[0].variant).toBe('warning');
  });

  it('navigates to /history on climate card click only for smarthome/admin', () => {
    const navigateSpy = vi.spyOn(router, 'navigateByUrl').mockResolvedValue(true);
    const card = fixture.nativeElement.querySelector('[data-testid="climate-card"]') as HTMLElement;
    expect(card.getAttribute('role')).toBe('link');
    card.click();
    expect(navigateSpy).toHaveBeenCalledWith('/history');

    navigateSpy.mockClear();
    setRoles(['member']);
    fixture.detectChanges();
    expect(card.getAttribute('role')).toBeNull();
    card.click();
    expect(navigateSpy).not.toHaveBeenCalled();
  });

  it('hides drinks, kiosk, and account quick actions for smarthome-only role', () => {
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('[data-testid="quick-action-drinks"]')).toBeNull();
    expect(el.querySelector('[data-testid="quick-action-kiosk"]')).toBeNull();
    expect(el.querySelector('[data-testid="quick-action-account"]')).toBeNull();
  });

  it('uses ZardUI semantic card directives and z-alert for smarthome errors', () => {
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelectorAll('[z-card-header]').length).toBeGreaterThanOrEqual(2);
    expect(el.querySelectorAll('[z-card-title]').length).toBeGreaterThanOrEqual(2);
    expect(el.querySelectorAll('[z-card-content]').length).toBeGreaterThanOrEqual(2);

    mockSmarthome.setSnapshot(makeSnapshot({ lastError: 'Relay unreachable' }));
    fixture.detectChanges();

    const alertEl = el.querySelector('z-alert');
    expect(alertEl).not.toBeNull();
    expect(alertEl?.textContent).toContain('Relay unreachable');
  });
});
