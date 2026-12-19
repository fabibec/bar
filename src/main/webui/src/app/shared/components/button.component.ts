import { Component, computed, input } from '@angular/core';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '../utils/cn';

export const buttonVariants = cva(
  'inline-flex items-center justify-center gap-2 whitespace-nowrap font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--text)]/40 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg)] disabled:pointer-events-none disabled:opacity-50 active:scale-[0.98] cursor-pointer select-none',
  {
    variants: {
      variant: {
        default:
          'bg-[var(--accent)] text-[var(--accent-foreground)] hover:bg-[var(--accent-hover)] shadow-xs',
        secondary:
          'bg-[var(--surface-muted)] text-[var(--text)] border border-[var(--border)] hover:bg-[var(--surface-muted)]/80',
        outline:
          'border border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-muted)] shadow-xs',
        ghost: 'bg-transparent text-[var(--text)] hover:bg-[var(--surface-muted)]',
        destructive: 'bg-[var(--danger)] text-white hover:opacity-90 shadow-xs',
        link: 'bg-transparent text-[var(--text)] underline-offset-4 hover:underline p-0 h-auto min-h-0',
      },
      size: {
        default: 'min-h-[44px] px-4 py-2 text-[14px] rounded-[var(--radius-control)]',
        sm: 'min-h-[36px] px-3 py-1.5 text-[13px] rounded-[var(--radius-control)]',
        lg: 'min-h-[48px] px-6 py-2.5 text-[15px] rounded-[var(--radius-control)] font-semibold',
        icon: 'min-h-[44px] min-w-[44px] h-11 w-11 rounded-[var(--radius-control)] p-0',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

export type ZButtonVariants = VariantProps<typeof buttonVariants>;

@Component({
  selector: 'button[z-button], a[z-button]',
  standalone: true,
  template: '<ng-content />',
  host: {
    '[class]': 'computedClass()',
  },
})
export class ZButtonComponent {
  readonly variant = input<ZButtonVariants['variant']>('default');
  readonly size = input<ZButtonVariants['size']>('default');
  readonly class = input<string>('');

  protected readonly computedClass = computed(() =>
    cn(buttonVariants({ variant: this.variant(), size: this.size() }), this.class()),
  );
}
