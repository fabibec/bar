import { Component, computed, input } from '@angular/core';
import { cn } from '../utils/cn';

const SAFE_HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

@Component({
  selector: 'z-avatar',
  standalone: true,
  template: '<span>{{ initials() }}</span>',
  host: {
    '[class]': 'computedClass()',
    '[style.background-color]': 'safeColor()',
    '[attr.aria-label]': 'name()',
  },
})
export class ZAvatarComponent {
  readonly name = input<string>('?');
  readonly color = input<string | null>(null);
  readonly size = input<'sm' | 'md' | 'lg'>('md');
  readonly class = input<string>('');

  protected readonly initials = computed(() => {
    const trimmed = this.name().trim();
    if (!trimmed) {
      return '?';
    }
    const parts = trimmed.split(/\s+/).filter(Boolean);
    if (parts.length === 1) {
      return parts[0].slice(0, 2).toUpperCase();
    }
    return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase();
  });

  protected readonly hasCustomColor = computed(() => {
    const candidate = this.color();
    return Boolean(candidate && SAFE_HEX_COLOR.test(candidate));
  });

  protected readonly safeColor = computed(() => {
    const candidate = this.color();
    if (candidate && SAFE_HEX_COLOR.test(candidate)) {
      return candidate;
    }
    return 'var(--accent)';
  });

  protected readonly computedClass = computed(() =>
    cn(
      'inline-flex shrink-0 items-center justify-center rounded-full font-semibold select-none shadow-xs',
      this.hasCustomColor() ? 'text-white' : 'text-[var(--accent-foreground)]',
      this.size() === 'sm' && 'h-8 w-8 text-[12px]',
      this.size() === 'md' && 'h-10 w-10 text-[14px]',
      this.size() === 'lg' && 'h-14 w-14 text-[18px]',
      this.class(),
    ),
  );
}
