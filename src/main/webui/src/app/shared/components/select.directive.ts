import { computed, Directive, input } from '@angular/core';
import { cn } from '../utils/cn';

@Directive({
  selector: 'select[z-select]',
  standalone: true,
  host: {
    '[class]': 'computedClass()',
  },
})
export class ZSelectDirective {
  readonly class = input<string>('');

  protected readonly computedClass = computed(() =>
    cn(
      'w-full min-h-[42px] rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-[14px] text-[var(--text)] shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--text)]/40 focus-visible:border-[var(--text)]/40 disabled:opacity-50 disabled:cursor-not-allowed',
      this.class(),
    ),
  );
}
