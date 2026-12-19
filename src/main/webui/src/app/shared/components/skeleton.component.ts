import { Component, computed, input } from '@angular/core';
import { cn } from '../utils/cn';

@Component({
  selector: 'z-skeleton',
  standalone: true,
  template: '',
  host: {
    'aria-hidden': 'true',
    '[class]': 'computedClass()',
  },
})
export class ZSkeletonComponent {
  readonly class = input<string>('');

  protected readonly computedClass = computed(() =>
    cn('block animate-pulse rounded-xl bg-[var(--surface-muted)]', this.class()),
  );
}
