import { Component, inject } from '@angular/core';
import {
  CircleAlert,
  CircleCheck,
  Info,
  LucideAngularModule,
  TriangleAlert,
  X,
} from 'lucide-angular';
import { ToastService, type ToastVariant } from '../../core/toast.service';
import { cn } from '../utils/cn';

@Component({
  selector: 'app-toast-container',
  standalone: true,
  imports: [LucideAngularModule],
  template: `
    <div
      class="pointer-events-none fixed inset-x-0 z-50 flex flex-col items-center gap-2 px-4"
      style="bottom: calc(5.25rem + env(safe-area-inset-bottom, 0px));"
      aria-live="polite"
    >
      @for (toast of toastService.toasts(); track toast.id) {
        <div [class]="toastClass(toast.variant)" role="status">
          <lucide-icon [img]="iconFor(toast.variant)" [size]="18" [class]="iconClass(toast.variant)" />
          <span class="flex-1 text-[14px] font-medium leading-snug text-[var(--text)]">
            {{ toast.message }}
          </span>
          @if (toast.action) {
            <button
              type="button"
              (click)="toastService.triggerAction(toast.id)"
              class="shrink-0 rounded-md border border-[var(--border)] bg-[var(--surface-muted)] px-2.5 py-1 text-[13px] font-medium text-[var(--text)] hover:bg-[var(--border)]/60 transition-colors cursor-pointer"
            >
              {{ toast.action.label }}
            </button>
          }
          <button
            type="button"
            aria-label="Schließen"
            (click)="toastService.dismiss(toast.id)"
            class="shrink-0 rounded-md p-1 text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)] transition-colors cursor-pointer"
          >
            <lucide-icon [img]="closeIcon" [size]="16" />
          </button>
        </div>
      }
    </div>
  `,
})
export class ToastContainerComponent {
  protected readonly toastService = inject(ToastService);
  protected readonly closeIcon = X;

  protected toastClass(variant: ToastVariant): string {
    return cn(
      'pointer-events-auto flex w-full max-w-md items-center gap-3 rounded-lg border bg-[var(--surface-elevated)] px-4 py-3 shadow-[var(--shadow-float)]',
      variant === 'error' ? 'border-[var(--danger)]/40' : 'border-[var(--border)]',
    );
  }

  protected iconFor(variant: ToastVariant) {
    switch (variant) {
      case 'success':
        return CircleCheck;
      case 'warning':
        return TriangleAlert;
      case 'error':
        return CircleAlert;
      default:
        return Info;
    }
  }

  protected iconClass(variant: ToastVariant): string {
    switch (variant) {
      case 'success':
        return 'shrink-0 text-[var(--success)]';
      case 'warning':
        return 'shrink-0 text-[var(--warning)]';
      case 'error':
        return 'shrink-0 text-[var(--danger)]';
      default:
        return 'shrink-0 text-[var(--text)]';
    }
  }
}
