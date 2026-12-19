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
      'relative inline-flex h-[31px] w-[51px] shrink-0 items-center rounded-full p-[2px] transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)] disabled:opacity-50 cursor-pointer',
      this.checked() ? 'bg-[var(--success)]' : 'bg-[var(--border)]',
      this.class(),
    ),
  );

  protected readonly thumbClass = computed(() =>
    cn(
      'pointer-events-none block h-[27px] w-[27px] rounded-full bg-white shadow-md transition-transform duration-200',
      this.checked() ? 'translate-x-[20px]' : 'translate-x-0',
    ),
  );

  protected toggle(): void {
    if (this.disabled()) {
      return;
    }
    this.checked.update((value) => !value);
  }
}
