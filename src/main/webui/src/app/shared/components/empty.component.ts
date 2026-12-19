import { Component, computed, input } from '@angular/core';
import { cn } from '../utils/cn';

@Component({
  selector: 'z-empty',
  standalone: true,
  host: {
    class: 'block',
  },
  template: `
    <div [class]="computedClass()">
      <p class="text-[15px] font-semibold tracking-tight text-[var(--text)]">
        {{ title() }}
      </p>
      @if (description()) {
        <p class="mt-1 max-w-sm text-[13px] leading-relaxed text-[var(--text-muted)]">
          {{ description() }}
        </p>
      }
      <div class="mt-4 empty:hidden">
        <ng-content />
      </div>
    </div>
  `,
})
export class ZEmptyComponent {
  readonly title = input.required<string>();
  readonly description = input<string>('');
  readonly class = input<string>('');

  protected readonly computedClass = computed(() =>
    cn(
      'flex flex-col items-center justify-center rounded-xl border border-dashed border-[var(--border)] bg-[var(--surface)]/50 px-6 py-10 text-center',
      this.class(),
    ),
  );
}
