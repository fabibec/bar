import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import type { DeviceSnapshotDto } from './api.models';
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

describe('SmarthomeService', () => {
  let service: SmarthomeService;
  let toast: ToastService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(SmarthomeService);
    toast = TestBed.inject(ToastService);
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
      JSON.stringify({ code: 'shelly_offline', message: 'Shelly relay is currently offline' }),
    );
    expect(accepted).toBe(false);
    expect(service.snapshot()).toBeNull();
    expect(toast.toasts().length).toBe(1);
    expect(toast.toasts()[0].variant).toBe('error');
    expect(toast.toasts()[0].message).toBe('Shelly relay is currently offline');
  });
});
