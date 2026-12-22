import { computed, effect, Injectable, inject, type OnDestroy, signal } from '@angular/core';
import {
  type DeviceSnapshotDto,
  type HeatingConfigPayload,
  isValidDeviceSnapshot,
  parseApiError,
  type TempTrend,
  type WsCommandPayload,
} from './api.models';
import { AuthService } from './auth.service';
import { LoggerService } from './logger.service';
import { ToastService } from './toast.service';

export type WsConnectionState = 'disconnected' | 'connecting' | 'connected';

const BASE_RECONNECT_MS = 1500;
const MAX_RECONNECT_MS = 30000;

@Injectable({
  providedIn: 'root',
})
export class SmarthomeService implements OnDestroy {
  private readonly authService = inject(AuthService);
  private readonly logger = inject(LoggerService);
  private readonly toast = inject(ToastService);

  private socket: WebSocket | null = null;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private reconnectAttempts = 0;
  private destroyed = false;
  private activeKey: string | null = null;

  private readonly _connectionState = signal<WsConnectionState>('disconnected');
  private readonly _snapshot = signal<DeviceSnapshotDto | null>(null);
  private readonly _lastRejectedFrameCount = signal(0);

  readonly connectionState = this._connectionState.asReadonly();
  readonly snapshot = this._snapshot.asReadonly();
  readonly lastRejectedFrameCount = this._lastRejectedFrameCount.asReadonly();

  readonly connected = computed(() => this._connectionState() === 'connected');
  readonly temperature = computed<number | null>(() => this._snapshot()?.temperature ?? null);
  readonly humidity = computed<number | null>(() => this._snapshot()?.humidity ?? null);
  readonly battery = computed<number | null>(() => this._snapshot()?.battery ?? null);
  readonly trend = computed<TempTrend>(() => this._snapshot()?.trend ?? 'stable');
  readonly relayOnline = computed<boolean>(() => this._snapshot()?.relayOnline ?? false);
  readonly relayOn = computed<boolean>(() => this._snapshot()?.relayOn ?? false);
  readonly autoEnabled = computed<boolean>(() => this._snapshot()?.autoEnabled ?? false);
  readonly targetTemperature = computed<number | null>(
    () => this._snapshot()?.targetTemperature ?? null,
  );
  readonly hysteresisC = computed<number | null>(() => this._snapshot()?.hysteresisC ?? null);
  readonly timerRemainingSeconds = computed<number>(
    () => this._snapshot()?.timerRemainingSeconds ?? 0,
  );
  readonly timerActive = computed<boolean>(() => this._snapshot()?.timerActive ?? false);
  readonly shutdownTime = computed<string | null>(() => this._snapshot()?.shutdownTime ?? null);
  readonly lastError = computed<string | null>(() => this._snapshot()?.lastError ?? null);

  constructor() {
    effect(() => {
      const canConnect = this.authService.hasAnyRole('member', 'smarthome', 'admin');
      const mode = this.authService.authMode();
      const isAuthenticated = this.authService.isAuthenticated();
      const userId = this.authService.currentUser()?.id ?? null;
      const devUserId = this.authService.devUserId();

      if (!canConnect || !mode || !isAuthenticated) {
        this.disconnect();
        return;
      }

      if (mode === 'zitadel') {
        const key = `zitadel:${userId ?? 'session'}`;
        if (this.activeKey !== key) {
          this.disconnect();
          this.activeKey = key;
          this.connectZitadel();
        }
      } else if (mode === 'dev' && devUserId !== null) {
        const key = `dev:${devUserId}`;
        if (this.activeKey !== key) {
          this.disconnect();
          this.activeKey = key;
          this.connectDev(devUserId);
        }
      } else {
        this.disconnect();
      }
    });
  }

  /** Parses and validates a raw JSON WebSocket frame; returns true if accepted. */
  handleRawMessage(rawData: string): boolean {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawData);
    } catch {
      this._lastRejectedFrameCount.update((n) => n + 1);
      this.logger.warn('smarthome_ws', 'invalid_json_frame');
      return false;
    }

    if (isValidDeviceSnapshot(parsed)) {
      this._snapshot.set(parsed);
      return true;
    }

    const serverError = parseApiError(parsed);
    if (serverError) {
      this.logger.warn('smarthome_ws', 'server_error_frame', { code: serverError.code });
      this.toast.error(serverError.message);
      return false;
    }

    this._lastRejectedFrameCount.update((n) => n + 1);
    this.logger.warn('smarthome_ws', 'rejected_malformed_snapshot');
    return false;
  }

  sendCommand(command: WsCommandPayload): boolean {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
      this.toast.warning('Keine Verbindung zur Heizungssteuerung.');
      return false;
    }
    try {
      this.socket.send(JSON.stringify(command));
      return true;
    } catch (err) {
      this.logger.error('smarthome_ws', 'command_send_failed', { err, type: command.type });
      this.toast.error('Befehl konnte nicht gesendet werden.');
      return false;
    }
  }

  toggle(): boolean {
    return this.sendCommand({ type: 'TOGGLE' });
  }

  setAuto(enabled: boolean): boolean {
    return this.sendCommand({ type: 'SET_AUTO', enabled });
  }

  adjustTarget(delta: number): boolean {
    if (!Number.isFinite(delta) || Math.abs(delta) > 20) {
      return false;
    }
    return this.sendCommand({ type: 'ADJUST_TARGET', delta });
  }

  setTarget(value: number): boolean {
    if (!Number.isFinite(value) || value < 10 || value > 30) {
      return false;
    }
    return this.sendCommand({ type: 'ADJUST_TARGET', value });
  }

  adjustTimer(deltaHours: number): boolean {
    if (!Number.isInteger(deltaHours) || deltaHours === 0 || Math.abs(deltaHours) > 12) {
      return false;
    }
    return this.sendCommand({ type: 'ADJUST_TIMER', deltaHours });
  }

  setConfig(config: HeatingConfigPayload): boolean {
    return this.sendCommand({ type: 'SET_CONFIG', ...config });
  }

  disconnect(): void {
    this.clearReconnectTimer();
    this.activeKey = null;
    if (this.socket) {
      const ws = this.socket;
      this.socket = null;
      ws.onopen = null;
      ws.onmessage = null;
      ws.onerror = null;
      ws.onclose = null;
      if (ws.readyState === WebSocket.CONNECTING || ws.readyState === WebSocket.OPEN) {
        ws.close();
      }
    }
    this._connectionState.set('disconnected');
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.disconnect();
  }

  private buildBaseUrl(): string {
    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${protocol}//${window.location.host}/ws/devices`;
  }

  private connectZitadel(): void {
    // Browser automatically attaches the HttpOnly BAR_SESSION cookie on WebSocket upgrade.
    this.openSocket(this.buildBaseUrl());
  }

  private connectDev(devUserId: number): void {
    const url = `${this.buildBaseUrl()}?devUserId=${encodeURIComponent(String(devUserId))}`;
    this.openSocket(url);
  }

  private openSocket(url: string, protocols?: string[]): void {
    if (this.destroyed || typeof WebSocket === 'undefined') {
      return;
    }
    this._connectionState.set('connecting');

    try {
      const ws = protocols ? new WebSocket(url, protocols) : new WebSocket(url);
      this.socket = ws;

      ws.onopen = () => {
        if (this.socket !== ws) {
          return;
        }
        this.reconnectAttempts = 0;
        this._connectionState.set('connected');
        this.logger.info('smarthome_ws', 'connected');
      };

      ws.onmessage = (event) => {
        if (this.socket !== ws || typeof event.data !== 'string') {
          return;
        }
        this.handleRawMessage(event.data);
      };

      ws.onerror = () => {
        if (this.socket !== ws) {
          return;
        }
        this.logger.warn('smarthome_ws', 'socket_error');
      };

      ws.onclose = () => {
        if (this.socket !== ws) {
          return;
        }
        this.socket = null;
        this._connectionState.set('disconnected');
        this.scheduleReconnect();
      };
    } catch (err) {
      this._connectionState.set('disconnected');
      this.logger.error('smarthome_ws', 'socket_create_failed', { err });
      this.scheduleReconnect();
    }
  }

  private scheduleReconnect(): void {
    if (this.destroyed || this.reconnectTimer !== null) {
      return;
    }
    if (!this.authService.hasAnyRole('member', 'smarthome', 'admin')) {
      return;
    }
    const delay = Math.min(BASE_RECONNECT_MS * 2 ** this.reconnectAttempts, MAX_RECONNECT_MS);
    this.reconnectAttempts++;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      const mode = this.authService.authMode();
      if (mode === 'zitadel') {
        if (this.authService.isAuthenticated()) {
          this.connectZitadel();
        }
      } else if (mode === 'dev') {
        const id = this.authService.devUserId();
        if (id !== null) {
          this.connectDev(id);
        }
      }
    }, delay);
  }

  private clearReconnectTimer(): void {
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }
}
