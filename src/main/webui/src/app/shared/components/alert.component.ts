import { Component, computed, input } from '@angular/core';
import { cva, type VariantProps } from 'class-variance-authority';
import { CircleAlert, CircleCheck, Info, LucideAngularModule, TriangleAlert } from 'lucide-angular';
import { cn } from '../utils/cn';

export const alertVariants = cva(
  'flex items-start gap-3 rounded-lg border p-3.5 text-[13px] leading-relaxed',
  {
    variants: {
      variant: {
        default: 'border-[var(--border)] bg-[var(--surface)] text-[var(--text)]',
        destructive: 'border-[var(--danger)]/35 bg-[var(--danger-soft)] text-[var(--danger)]',
        warning: 'border-[var(--warning)]/35 bg-[var(--warning-soft)] text-[var(--warning)]',
        success: 'border-[var(--success)]/35 bg-[var(--success-soft)] text-[var(--success)]',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
);

export type ZAlertVariants = VariantProps<typeof alertVariants>;

@Component({
  selector: 'z-alert',
  standalone: true,
  imports: [LucideAngularModule],
  host: {
    class: 'block',
  },
  template: `
    <div [attr.role]="role()" [class]="computedClass()">
      <lucide-icon [img]="icon()" [size]="17" class="mt-0.5 shrink-0" />
      <div class="min-w-0 flex-1 space-y-0.5">
        @if (title()) {
          <p class="font-semibold leading-snug">{{ title() }}</p>
        }
        <div class="text-[var(--text)]/90">
          <ng-content />
        </div>
      </div>
    </div>
  `,
})
export class ZAlertComponent {
  readonly variant = input<'default' | 'destructive' | 'warning' | 'success'>('default');
  readonly title = input<string>('');
  readonly class = input<string>('');

  protected readonly role = computed(() => {
    const v = this.variant();
    return v === 'destructive' || v === 'warning' ? 'alert' : 'status';
  });

  protected readonly icon = computed(() => {
    switch (this.variant()) {
      case 'destructive':
        return CircleAlert;
      case 'warning':
        return TriangleAlert;
      case 'success':
        return CircleCheck;
      default:
        return Info;
    }
  });

  protected readonly computedClass = computed(() =>
    cn(alertVariants({ variant: this.variant() }), this.class()),
  );
}
