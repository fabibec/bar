import { Component, computed, input } from '@angular/core';
import {
  Beer,
  Coffee,
  CupSoda,
  Flame,
  GlassWater,
  LucideAngularModule,
  type LucideIconData,
  Martini,
  Wine,
} from 'lucide-angular';
import { cn } from '../utils/cn';

export const DRINK_ICON_OPTIONS = [
  { value: 'sports_bar', label: 'Bier' },
  { value: 'local_drink', label: 'Softdrink' },
  { value: 'water_drop', label: 'Wasser' },
  { value: 'local_bar', label: 'Longdrink' },
  { value: 'wine_bar', label: 'Wein / Spritz' },
  { value: 'liquor', label: 'Shot' },
  { value: 'coffee', label: 'Kaffee' },
] as const;

const DRINK_ICON_MAP: Record<string, LucideIconData> = {
  sports_bar: Beer,
  beer: Beer,
  local_drink: CupSoda,
  cup_soda: CupSoda,
  water_drop: GlassWater,
  glass_water: GlassWater,
  local_bar: Martini,
  martini: Martini,
  wine_bar: Wine,
  wine: Wine,
  liquor: Flame,
  flame: Flame,
  coffee: Coffee,
};

const ASCII_SLUG_PATTERN = /[a-zA-Z0-9_]/;
const MAX_EMOJI_LENGTH = 8;

type ResolvedDrinkIcon =
  { kind: 'empty' } | { kind: 'emoji'; value: string } | { kind: 'lucide'; img: LucideIconData };

@Component({
  selector: 'z-drink-icon',
  standalone: true,
  imports: [LucideAngularModule],
  host: {
    '[class]': 'hostClass()',
    'aria-hidden': 'true',
  },
  template: `
    @switch (resolved().kind) {
      @case ('emoji') {
        <span
          class="inline-flex items-center justify-center leading-none select-none"
          [style.font-size.px]="size()"
          >{{ emojiValue() }}</span
        >
      }
      @case ('lucide') {
        <lucide-icon [img]="lucideIcon()" [size]="size()" />
      }
    }
  `,
})
export class DrinkIconComponent {
  readonly icon = input<string | null | undefined>(null);
  readonly size = input<number>(18);
  readonly class = input<string>('');

  protected readonly hostClass = computed(() =>
    cn('inline-flex shrink-0 items-center justify-center', this.class()),
  );

  protected readonly resolved = computed<ResolvedDrinkIcon>(() => {
    const trimmed = (this.icon() ?? '').trim();
    if (!trimmed) {
      return { kind: 'empty' };
    }
    const mapped = DRINK_ICON_MAP[trimmed.toLowerCase()];
    if (mapped) {
      return { kind: 'lucide', img: mapped };
    }
    if (!ASCII_SLUG_PATTERN.test(trimmed) && trimmed.length <= MAX_EMOJI_LENGTH) {
      return { kind: 'emoji', value: trimmed };
    }
    return { kind: 'lucide', img: Beer };
  });

  protected readonly emojiValue = computed(() => {
    const current = this.resolved();
    return current.kind === 'emoji' ? current.value : '';
  });

  protected readonly lucideIcon = computed(() => {
    const current = this.resolved();
    return current.kind === 'lucide' ? current.img : Beer;
  });
}
