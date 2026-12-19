import { computed, Directive, input } from '@angular/core';
import { cn } from '../utils/cn';

@Directive({
  selector: 'table[z-table]',
  standalone: true,
  host: {
    '[class]': 'computedClass()',
  },
})
export class ZTableDirective {
  readonly class = input<string>('');

  protected readonly computedClass = computed(() =>
    cn('w-full caption-bottom text-[14px] text-[var(--text)]', this.class()),
  );
}

@Directive({
  selector: 'thead[z-table-header]',
  standalone: true,
  host: {
    '[class]': 'computedClass()',
  },
})
export class ZTableHeaderDirective {
  readonly class = input<string>('');

  protected readonly computedClass = computed(() =>
    cn('[&_tr]:border-b [&_tr]:border-[var(--border)]', this.class()),
  );
}

@Directive({
  selector: 'tbody[z-table-body]',
  standalone: true,
  host: {
    '[class]': 'computedClass()',
  },
})
export class ZTableBodyDirective {
  readonly class = input<string>('');

  protected readonly computedClass = computed(() => cn('[&_tr:last-child]:border-0', this.class()));
}

@Directive({
  selector: 'tr[z-table-row]',
  standalone: true,
  host: {
    '[class]': 'computedClass()',
  },
})
export class ZTableRowDirective {
  readonly class = input<string>('');

  protected readonly computedClass = computed(() =>
    cn(
      'border-b border-[var(--border)] transition-colors hover:bg-[var(--surface-muted)]/50',
      this.class(),
    ),
  );
}

@Directive({
  selector: 'th[z-table-head]',
  standalone: true,
  host: {
    '[class]': 'computedClass()',
  },
})
export class ZTableHeadDirective {
  readonly class = input<string>('');

  protected readonly computedClass = computed(() =>
    cn(
      'h-10 px-4 text-left align-middle text-[12px] font-medium text-[var(--text-muted)]',
      this.class(),
    ),
  );
}

@Directive({
  selector: 'td[z-table-cell]',
  standalone: true,
  host: {
    '[class]': 'computedClass()',
  },
})
export class ZTableCellDirective {
  readonly class = input<string>('');

  protected readonly computedClass = computed(() => cn('px-4 py-3 align-middle', this.class()));
}
