import { Component, computed, Directive, input } from '@angular/core';
import { cn } from '../utils/cn';

@Component({
  selector: 'z-card',
  standalone: true,
  template: '<ng-content />',
  host: {
    class: 'block',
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

@Directive({
  selector: '[z-card-header]',
  standalone: true,
  host: {
    '[class]': 'computedClass()',
  },
})
export class ZCardHeaderDirective {
  readonly class = input<string>('');

  protected readonly computedClass = computed(() =>
    cn('flex flex-col space-y-1.5 p-5 pb-3', this.class()),
  );
}

@Directive({
  selector: '[z-card-title]',
  standalone: true,
  host: {
    '[class]': 'computedClass()',
  },
})
export class ZCardTitleDirective {
  readonly class = input<string>('');

  protected readonly computedClass = computed(() =>
    cn('text-[16px] font-semibold leading-none tracking-tight text-[var(--text)]', this.class()),
  );
}

@Directive({
  selector: '[z-card-description]',
  standalone: true,
  host: {
    '[class]': 'computedClass()',
  },
})
export class ZCardDescriptionDirective {
  readonly class = input<string>('');

  protected readonly computedClass = computed(() =>
    cn('text-[13px] text-[var(--text-muted)]', this.class()),
  );
}

@Directive({
  selector: '[z-card-content]',
  standalone: true,
  host: {
    '[class]': 'computedClass()',
  },
})
export class ZCardContentDirective {
  readonly class = input<string>('');

  protected readonly computedClass = computed(() => cn('p-5 pt-0', this.class()));
}

@Directive({
  selector: '[z-card-footer]',
  standalone: true,
  host: {
    '[class]': 'computedClass()',
  },
})
export class ZCardFooterDirective {
  readonly class = input<string>('');

  protected readonly computedClass = computed(() =>
    cn('flex items-center gap-2 p-5 pt-0', this.class()),
  );
}
