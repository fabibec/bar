import { Component, computed, input } from '@angular/core';
import { cn } from '../utils/cn';

@Component({
  selector: 'z-separator',
  standalone: true,
  template: '',
  host: {
    class: 'block',
    role: 'separator',
    '[attr.aria-orientation]': 'orientation()',
    '[class]': 'computedClass()',
  },
})
export class ZSeparatorComponent {
  readonly orientation = input<'horizontal' | 'vertical'>('horizontal');
  readonly class = input<string>('');

  protected readonly computedClass = computed(() =>
    cn(
      'block shrink-0 bg-[var(--border)]',
      this.orientation() === 'horizontal' ? 'h-px w-full' : 'h-full w-px',
      this.class(),
    ),
  );
}
