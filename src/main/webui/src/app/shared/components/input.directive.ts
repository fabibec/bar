import { computed, Directive, input } from '@angular/core';
import { cn } from '../utils/cn';

@Directive({
  selector: 'input[z-input], textarea[z-input]',
  standalone: true,
  host: {
    '[class]': 'computedClass()',
  },
})
export class ZInputDirective {
  readonly class = input<string>('');

  protected readonly computedClass = computed(() =>
    cn(
      'w-full min-h-[44px] rounded-[var(--radius-control)] border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2 text-[15px] text-[var(--text)] placeholder:text-[var(--text-muted)] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:border-transparent disabled:opacity-50 disabled:cursor-not-allowed',
      this.class(),
    ),
  );
}
