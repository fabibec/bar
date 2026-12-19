import { Component, computed, HostListener, input, model } from '@angular/core';
import { LucideAngularModule, X } from 'lucide-angular';
import { cn } from '../utils/cn';

@Component({
  selector: 'z-dialog',
  standalone: true,
  imports: [LucideAngularModule],
  template: `
    @if (open()) {
      <div
        class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/40 backdrop-blur-sm p-0 sm:p-4"
        (click)="onBackdropClick()"
      >
        <div
          role="dialog"
          aria-modal="true"
          [attr.aria-label]="title()"
          [class]="panelClass()"
          (click)="$event.stopPropagation()"
        >
          <div class="flex items-center justify-between gap-3 pb-3">
            @if (title()) {
              <h2 class="text-[18px] font-semibold tracking-tight text-[var(--text)]">
                {{ title() }}
              </h2>
            } @else {
              <span></span>
            }
            <button
              type="button"
              aria-label="Schließen"
              (click)="close()"
              class="inline-flex h-9 w-9 items-center justify-center rounded-full bg-[var(--surface-muted)] text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer transition-colors"
            >
              <lucide-icon [img]="closeIcon" [size]="18" />
            </button>
          </div>
          <ng-content />
        </div>
      </div>
    }
  `,
})
export class ZDialogComponent {
  readonly open = model<boolean>(false);
  readonly title = input<string>('');
  readonly closeOnBackdrop = input<boolean>(true);
  readonly class = input<string>('');

  protected readonly closeIcon = X;

  protected readonly panelClass = computed(() =>
    cn(
      'w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl border border-[var(--border)] bg-[var(--surface-elevated)] p-5 shadow-[var(--shadow-float)] safe-bottom',
      this.class(),
    ),
  );

  @HostListener('document:keydown.escape')
  protected onEscape(): void {
    if (this.open()) {
      this.close();
    }
  }

  protected onBackdropClick(): void {
    if (this.closeOnBackdrop()) {
      this.close();
    }
  }

  protected close(): void {
    this.open.set(false);
  }
}
