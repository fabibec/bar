import { Component, computed, input } from '@angular/core';
import { cn } from '../utils/cn';

@Component({
  selector: 'z-card',
  standalone: true,
  template: '<ng-content />',
  host: {
    '[class]': 'computedClass()',
  },
})
export class ZCardComponent {
  readonly class = input<string>('');
  readonly padded = input<boolean>(true);

  protected readonly computedClass = computed(() =>
    cn('block hig-card text-[var(--text)]', this.padded() ? 'p-5' : '', this.class()),
  );
}
