import { Component, computed, input, model } from '@angular/core';
import { cn } from '../utils/cn';

@Component({
  selector: 'z-switch',
  standalone: true,
  template: `
    <button
      type="button"
      role="switch"
      [attr.aria-checked]="checked()"
      [attr.aria-label]="ariaLabel()"
      [disabled]="disabled()"
      (click)="toggle()"
      [class]="trackClass()"
    >
      <span [class]="thumbClass()"></span>
    </button>
  `,
})
export class ZSwitchComponent {
  readonly checked = model<boolean>(false);
  readonly disabled = input<boolean>(false);
  readonly ariaLabel = input<string>('Umschalten');
  readonly class = input<string>('');

  protected readonly trackClass = computed(() =>
    cn(
      'relative inline-flex h-6 w-11 shrink-0 items-center rounded-full border transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--text)]/40 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)] disabled:opacity-50 cursor-pointer',
      this.checked()
        ? 'bg-[var(--accent)] border-transparent'
        : 'bg-[var(--surface-muted)] border-[var(--border)]',
      this.class(),
    ),
  );

  protected readonly thumbClass = computed(() =>
    cn(
      'pointer-events-none block h-5 w-5 rounded-full shadow-xs transition-transform duration-150',
      this.checked()
        ? 'translate-x-5 bg-[var(--accent-foreground)]'
        : 'translate-x-0.5 bg-[var(--text-muted)]',
    ),
  );

  protected toggle(): void {
    if (this.disabled()) {
      return;
    }
    this.checked.update((value) => !value);
  }
}
