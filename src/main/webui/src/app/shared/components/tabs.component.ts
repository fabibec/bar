import { Component, computed, input, model } from '@angular/core';
import { cn } from '../utils/cn';

export interface ZTabItem {
  value: string;
  label: string;
}

@Component({
  selector: 'z-tabs',
  standalone: true,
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
      'inline-flex w-full overflow-hidden items-center gap-1 rounded-[var(--radius-control)] bg-[var(--surface-muted)] p-1',
      this.class(),
    ),
  );

  protected tabClass(tabValue: string): string {
    const active = this.value() === tabValue;
    return cn(
      'min-w-0 flex-1 truncate min-h-[36px] rounded-[calc(var(--radius-control)-3px)] px-1.5 sm:px-3 py-1.5 text-[12px] sm:text-[14px] font-medium transition-all cursor-pointer select-none',
      active
        ? 'bg-[var(--surface)] text-[var(--text)] shadow-sm'
        : 'text-[var(--text-muted)] hover:text-[var(--text)]',
    );
  }
}
