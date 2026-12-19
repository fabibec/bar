import { Component, computed, input, model } from '@angular/core';
import { cn } from '../utils/cn';

export interface ZTabItem {
  value: string;
  label: string;
}

@Component({
  selector: 'z-tabs',
  standalone: true,
  host: {
    class: 'block',
  },
  template: `
    <div role="tablist" [class]="containerClass()">
      @for (tab of items(); track tab.value) {
        <button
          type="button"
          role="tab"
          [attr.aria-selected]="value() === tab.value"
          (click)="value.set(tab.value)"
          [class]="tabClass(tab.value)"
        >
          {{ tab.label }}
        </button>
      }
    </div>
  `,
})
export class ZTabsComponent {
  readonly items = input.required<ZTabItem[]>();
  readonly value = model.required<string>();
  readonly class = input<string>('');

  protected readonly containerClass = computed(() =>
    cn(
      'inline-flex w-full overflow-hidden items-center gap-1 rounded-lg border border-[var(--border)]/60 bg-[var(--surface-muted)] p-1',
      this.class(),
    ),
  );

  protected tabClass(tabValue: string): string {
    const active = this.value() === tabValue;
    return cn(
      'min-w-0 flex-auto sm:flex-1 truncate min-h-[36px] rounded-md px-2 sm:px-3 py-1.5 text-[12px] sm:text-[13px] font-medium transition-colors cursor-pointer select-none',
      active
        ? 'bg-[var(--surface)] text-[var(--text)] shadow-xs'
        : 'text-[var(--text-muted)] hover:text-[var(--text)]',
    );
  }
}
