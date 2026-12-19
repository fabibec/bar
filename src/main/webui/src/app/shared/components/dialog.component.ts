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
        class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-[2px] p-0 sm:p-4"
        (click)="onBackdropClick()"
      >
        <div
          role="dialog"
          aria-modal="true"
          [attr.aria-label]="title()"
          [class]="panelClass()"
          (click)="$event.stopPropagation()"
        >
          <div class="shrink-0 flex items-center justify-between gap-3 border-b border-[var(--border)] px-6 py-4">
            @if (title()) {
              <h2 class="text-[16px] font-semibold tracking-tight text-[var(--text)]">
                {{ title() }}
              </h2>
            } @else {
              <span></span>
            }
            <button
              type="button"
              aria-label="Schließen"
              (click)="close()"
              class="inline-flex h-8 w-8 items-center justify-center rounded-md text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--text)]/40 cursor-pointer transition-colors"
            >
              <lucide-icon [img]="closeIcon" [size]="18" />
            </button>
          </div>
          <div
            data-testid="z-dialog-body"
            class="min-h-0 flex-1 overflow-y-auto px-6 pt-5 pb-2"
          >
            <ng-content />
          </div>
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
      'flex max-h-[88vh] w-full sm:max-w-md flex-col overflow-hidden rounded-t-2xl sm:rounded-xl border border-[var(--border)] bg-[var(--surface-elevated)] pb-[calc(1rem+env(safe-area-inset-bottom,0px))] shadow-[var(--shadow-float)]',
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
