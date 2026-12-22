import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DeviceSnapshotDto, UserDto } from './api.models';
import { AuthService } from './auth.service';
import { SmarthomeService } from './smarthome.service';
import { ToastService } from './toast.service';

const VALID_SNAPSHOT: DeviceSnapshotDto = {
  type: 'snapshot',
  relayOnline: true,
  relayOn: true,
  lastError: null,
  temperature: 21.5,
  humidity: 48,
  battery: 87,
  trend: 'warmer',
  autoEnabled: true,
  targetTemperature: 22,
  hysteresisC: 0.5,
  timerRemainingSeconds: 3600,
  timerActive: true,
  shutdownTime: '02:00',
  updatedAt: '2026-12-19T13:00:00Z',
};

const MEMBER_USER: UserDto = {
  id: 3,
  username: 'alice',
  displayName: 'Alice',
  email: 'alice@example.test',
  avatarColor: '#18181b',
  active: true,
  roles: ['member'],
  createdAt: '2026-01-01T00:00:00Z',
};

describe('SmarthomeService', () => {
  let service: SmarthomeService;
  let toast: ToastService;
  let auth: AuthService;
  const originalWebSocket = globalThis.WebSocket;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(SmarthomeService);
    toast = TestBed.inject(ToastService);
    auth = TestBed.inject(AuthService);
  });

  afterEach(() => {
    service.disconnect();
    globalThis.WebSocket = originalWebSocket;
  });

  it('accepts valid DeviceSnapshotDto frames and updates signals', () => {
    const accepted = service.handleRawMessage(JSON.stringify(VALID_SNAPSHOT));
    expect(accepted).toBe(true);
    expect(service.temperature()).toBe(21.5);
    expect(service.humidity()).toBe(48);
    expect(service.battery()).toBe(87);
    expect(service.trend()).toBe('warmer');
    expect(service.relayOn()).toBe(true);
    expect(service.targetTemperature()).toBe(22);
    expect(service.timerRemainingSeconds()).toBe(3600);
    expect(service.lastRejectedFrameCount()).toBe(0);
  });

  it('rejects malformed JSON without crashing', () => {
    expect(service.handleRawMessage('{not-json')).toBe(false);
    expect(service.snapshot()).toBeNull();
    expect(service.lastRejectedFrameCount()).toBe(1);
  });

  it('rejects out-of-range temperature, humidity, battery, and target values', () => {
    const badFrames = [
      { ...VALID_SNAPSHOT, temperature: 120 },
      { ...VALID_SNAPSHOT, temperature: -80 },
      { ...VALID_SNAPSHOT, humidity: 150 },
      { ...VALID_SNAPSHOT, battery: -1 },
      { ...VALID_SNAPSHOT, targetTemperature: 50 },
      { ...VALID_SNAPSHOT, hysteresisC: 5.0 },
      { ...VALID_SNAPSHOT, timerRemainingSeconds: 99999 },
      { ...VALID_SNAPSHOT, trend: 'scorching' },
      { ...VALID_SNAPSHOT, shutdownTime: '25:99' },
      { ...VALID_SNAPSHOT, type: 'other' },
    ];

    for (const frame of badFrames) {
      expect(service.handleRawMessage(JSON.stringify(frame))).toBe(false);
    }
    expect(service.snapshot()).toBeNull();
    expect(service.lastRejectedFrameCount()).toBe(badFrames.length);
  });

  it('surfaces backend error frames as error toasts without updating snapshot', () => {
    const accepted = service.handleRawMessage(
      JSON.stringify({
        error: { code: 'shelly_offline', message: 'Shelly relay is currently offline' },
      }),
    );
    expect(accepted).toBe(false);
    expect(service.snapshot()).toBeNull();
    expect(toast.toasts().length).toBe(1);
    expect(toast.toasts()[0].variant).toBe('error');
    expect(toast.toasts()[0].message).toBe('Shelly relay is currently offline');
  });

  it('connects to /ws/devices in zitadel mode using cookie auth without bearer subprotocol', () => {
    const ctorCalls: Array<{ url: string; protocols: string | string[] | undefined }> = [];
    class FakeWebSocket {
      static readonly CONNECTING = 0;
      static readonly OPEN = 1;
      readyState = FakeWebSocket.OPEN;
      onopen: (() => void) | null = null;
      onmessage: ((e: MessageEvent) => void) | null = null;
      onerror: (() => void) | null = null;
      onclose: (() => void) | null = null;
      close = vi.fn();
      send = vi.fn();
      constructor(url: string, protocols?: string | string[]) {
        ctorCalls.push({ url, protocols });
      }
    }
    globalThis.WebSocket = FakeWebSocket as unknown as typeof WebSocket;

    auth.setStateForTesting({
      config: {
        authMode: 'zitadel',
        zitadelIssuer: 'https://auth.example.test',
        zitadelClientId: 'bar-web',
        zitadelScope: 'openid profile email',
        barName: 'Bar',
      },
      user: MEMBER_USER,
    });
    TestBed.flushEffects();

    expect(ctorCalls.length).toBe(1);
    expect(ctorCalls[0].url).toMatch(/^wss?:\/\/[^/]+\/ws\/devices$/);
    expect(ctorCalls[0].protocols).toBeUndefined();
  });

  it('connects with ?devUserId query parameter in dev mode', () => {
    const ctorCalls: Array<{ url: string; protocols: string | string[] | undefined }> = [];
    class FakeWebSocket {
      static readonly CONNECTING = 0;
      static readonly OPEN = 1;
      readyState = FakeWebSocket.OPEN;
      onopen: (() => void) | null = null;
      onmessage: ((e: MessageEvent) => void) | null = null;
      onerror: (() => void) | null = null;
      onclose: (() => void) | null = null;
      close = vi.fn();
      send = vi.fn();
      constructor(url: string, protocols?: string | string[]) {
        ctorCalls.push({ url, protocols });
      }
    }
    globalThis.WebSocket = FakeWebSocket as unknown as typeof WebSocket;

    auth.setStateForTesting({
      config: {
        authMode: 'dev',
        zitadelIssuer: '',
        zitadelClientId: '',
        zitadelScope: '',
        barName: 'Bar',
      },
      user: MEMBER_USER,
      devUserId: 3,
    });
    TestBed.flushEffects();

    expect(ctorCalls.length).toBe(1);
    expect(ctorCalls[0].url).toMatch(/^wss?:\/\/[^/]+\/ws\/devices\?devUserId=3$/);
    expect(ctorCalls[0].protocols).toBeUndefined();
  });
});
