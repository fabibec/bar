import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { DRINK_ICON_OPTIONS, DrinkIconComponent } from './drink-icon.component';

function renderIcon(icon: string | null | undefined, size = 18): HTMLElement {
  const fixture = TestBed.createComponent(DrinkIconComponent);
  fixture.componentRef.setInput('icon', icon);
  fixture.componentRef.setInput('size', size);
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

describe('DrinkIconComponent', () => {
  it('exports the expected 7 DRINK_ICON_OPTIONS entries', () => {
    expect(DRINK_ICON_OPTIONS).toEqual([
      { value: 'sports_bar', label: 'Bier' },
      { value: 'local_drink', label: 'Softdrink' },
      { value: 'water_drop', label: 'Wasser' },
      { value: 'local_bar', label: 'Longdrink' },
      { value: 'wine_bar', label: 'Wein / Spritz' },
      { value: 'liquor', label: 'Shot' },
      { value: 'coffee', label: 'Kaffee' },
    ]);
  });

  it('renders an SVG icon and never raw slug text for all mapped slugs and aliases', () => {
    const slugs = [
      'sports_bar',
      'beer',
      'local_drink',
      'cup_soda',
      'water_drop',
      'glass_water',
      'local_bar',
      'martini',
      'wine_bar',
      'wine',
      'liquor',
      'flame',
      'coffee',
      'SPORTS_BAR',
      '  Coffee  ',
    ];

    for (const slug of slugs) {
      const el = renderIcon(slug, 20);
      expect(el.querySelector('svg')).not.toBeNull();
      expect(el.textContent?.trim()).toBe('');
    }
  });

  it('renders short non-ASCII emoji icons as a span without an SVG', () => {
    const el = renderIcon('🍺', 22);
    const span = el.querySelector('span');
    expect(span).not.toBeNull();
    expect(span?.textContent?.trim()).toBe('🍺');
    expect(el.querySelector('svg')).toBeNull();
  });

  it('renders empty when icon is null, undefined, or blank', () => {
    for (const empty of [null, undefined, '', '   ']) {
      const el = renderIcon(empty);
      expect(el.querySelector('svg')).toBeNull();
      expect(el.querySelector('span')).toBeNull();
      expect(el.textContent?.trim()).toBe('');
    }
  });

  it('falls back to Beer SVG for unknown slugs, injection strings, and long non-ASCII values', () => {
    for (const bad of [
      'unknown_slug',
      'material_icon_xyz',
      '<script>alert(1)</script>',
      '🍺🍺🍺🍺🍺',
    ]) {
      const el = renderIcon(bad);
      expect(el.querySelector('svg')).not.toBeNull();
      expect(el.textContent?.trim()).toBe('');
    }
  });
});
