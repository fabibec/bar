import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_TOAST_DURATION_MS, ToastService } from './toast.service';

describe('ToastService', () => {
  let service: ToastService;

  beforeEach(() => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({});
    service = TestBed.inject(ToastService);
  });

  afterEach(() => {
    service.clear();
    vi.useRealTimers();
  });

  it('auto-dismisses toast after default 5s duration', () => {
    service.info('Hallo Welt');
    expect(service.toasts().length).toBe(1);

    vi.advanceTimersByTime(DEFAULT_TOAST_DURATION_MS - 1);
    expect(service.toasts().length).toBe(1);

    vi.advanceTimersByTime(1);
    expect(service.toasts().length).toBe(0);
  });

  it('triggers undo callback and dismisses immediately', () => {
    const undo = vi.fn();
    const id = service.showUndo('Bier gebucht', undo);

    expect(service.toasts().length).toBe(1);
    expect(service.toasts()[0].action?.label).toBe('Rückgängig');

    service.triggerAction(id);
    expect(undo).toHaveBeenCalledTimes(1);
    expect(service.toasts().length).toBe(0);

    // Subsequent timer tick must not throw or re-invoke.
    vi.advanceTimersByTime(DEFAULT_TOAST_DURATION_MS);
    expect(undo).toHaveBeenCalledTimes(1);
  });

  it('caps visible queue size at 4 items', () => {
    for (let i = 1; i <= 6; i++) {
      service.info(`Toast ${i}`);
    }
    expect(service.toasts().length).toBe(4);
    expect(service.toasts()[0].message).toBe('Toast 3');
    expect(service.toasts()[3].message).toBe('Toast 6');
  });
});
