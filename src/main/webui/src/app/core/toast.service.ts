import { Injectable, type OnDestroy, signal } from '@angular/core';

export type ToastVariant = 'info' | 'success' | 'warning' | 'error';

export interface ToastAction {
  label: string;
  callback: () => void | Promise<void>;
}

export interface ToastMessage {
  id: number;
  message: string;
  variant: ToastVariant;
  durationMs: number;
  action?: ToastAction;
}

export interface ShowToastOptions {
  variant?: ToastVariant;
  durationMs?: number;
  action?: ToastAction;
}

export const DEFAULT_TOAST_DURATION_MS = 5000;

@Injectable({
  providedIn: 'root',
})
export class ToastService implements OnDestroy {
  private readonly _toasts = signal<ToastMessage[]>([]);
  private readonly timers = new Map<number, ReturnType<typeof setTimeout>>();
  private nextId = 1;

  readonly toasts = this._toasts.asReadonly();

  show(message: string, options: ShowToastOptions = {}): number {
    const id = this.nextId++;
    const durationMs = options.durationMs ?? DEFAULT_TOAST_DURATION_MS;
    const toast: ToastMessage = {
      id,
      message,
      variant: options.variant ?? 'info',
      durationMs,
      action: options.action,
    };

    this._toasts.update((list) => [...list.slice(-3), toast]);

    if (durationMs > 0) {
      const timer = setTimeout(() => {
        this.dismiss(id);
      }, durationMs);
      this.timers.set(id, timer);
    }

    return id;
  }

  success(message: string, options: Omit<ShowToastOptions, 'variant'> = {}): number {
    return this.show(message, { ...options, variant: 'success' });
  }

  info(message: string, options: Omit<ShowToastOptions, 'variant'> = {}): number {
    return this.show(message, { ...options, variant: 'info' });
  }

  warning(message: string, options: Omit<ShowToastOptions, 'variant'> = {}): number {
    return this.show(message, { ...options, variant: 'warning' });
  }

  error(message: string, options: Omit<ShowToastOptions, 'variant'> = {}): number {
    return this.show(message, { ...options, variant: 'error' });
  }

  showUndo(
    message: string,
    onUndo: () => void | Promise<void>,
    durationMs = DEFAULT_TOAST_DURATION_MS,
  ): number {
    return this.show(message, {
      variant: 'success',
      durationMs,
      action: {
        label: 'Rückgängig',
        callback: onUndo,
      },
    });
  }

  triggerAction(id: number): void {
    const toast = this._toasts().find((t) => t.id === id);
    if (!toast?.action) {
      return;
    }
    const callback = toast.action.callback;
    this.dismiss(id);
    void callback();
  }

  dismiss(id: number): void {
    const timer = this.timers.get(id);
    if (timer !== undefined) {
      clearTimeout(timer);
      this.timers.delete(id);
    }
    this._toasts.update((list) => list.filter((item) => item.id !== id));
  }

  clear(): void {
    for (const timer of this.timers.values()) {
      clearTimeout(timer);
    }
    this.timers.clear();
    this._toasts.set([]);
  }

  ngOnDestroy(): void {
    this.clear();
  }
}
