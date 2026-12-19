import { Component, computed, input } from '@angular/core';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../utils/cn';

export const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[12px] font-medium whitespace-nowrap transition-colors',
  {
    variants: {
      variant: {
        default: 'bg-[var(--accent)] text-[var(--accent-foreground)]',
        secondary: 'bg-[var(--surface-muted)] text-[var(--text)] border border-[var(--border)]/60',
        success: 'bg-[var(--success-soft)] text-[var(--success)]',
        warning: 'bg-[var(--warning-soft)] text-[var(--warning)]',
        destructive: 'bg-[var(--danger-soft)] text-[var(--danger)]',
        outline: 'border border-[var(--border)] text-[var(--text-muted)]',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

export type ZBadgeVariants = VariantProps<typeof badgeVariants>;

@Component({
  selector: 'z-badge',
  standalone: true,
  template: '<ng-content />',
  host: {
    '[class]': 'computedClass()',
  },
})
export class ZBadgeComponent {
  readonly variant = input<ZBadgeVariants['variant']>('default');
  readonly class = input<string>('');

  protected readonly computedClass = computed(() =>
    cn(badgeVariants({ variant: this.variant() }), this.class()),
  );
}
