import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { type ZTabItem, ZTabsComponent } from './tabs.component';

@Component({
  standalone: true,
  imports: [ZTabsComponent],
  template: `<z-tabs [items]="items" [(value)]="value" />`,
})
class TabsHostComponent {
  readonly items: ZTabItem[] = [
    { value: 'users', label: 'Nutzer' },
    { value: 'drinks', label: 'Getränke' },
    { value: 'settings', label: 'Einstellungen' },
    { value: 'protocol', label: 'Protokoll' },
  ];
  readonly value = signal('users');
}

describe('ZTabsComponent', () => {
  it('uses flex-auto on mobile and equal-width sm:flex-1 on wider viewports so long labels like Einstellungen do not truncate on 390px screens', async () => {
    await TestBed.configureTestingModule({
      imports: [TabsHostComponent],
    }).compileComponents();

    const fixture = TestBed.createComponent(TabsHostComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const tabs = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('[role="tab"]'),
    ) as HTMLButtonElement[];

    expect(tabs.length).toBe(4);
    for (const tab of tabs) {
      expect(tab.className).toContain('flex-auto');
      expect(tab.className).toContain('sm:flex-1');
    }
  });

  it('switches active value when clicking a tab', async () => {
    await TestBed.configureTestingModule({
      imports: [TabsHostComponent],
    }).compileComponents();

    const fixture = TestBed.createComponent(TabsHostComponent);
    fixture.detectChanges();
    await fixture.whenStable();

    const tabs = Array.from(
      (fixture.nativeElement as HTMLElement).querySelectorAll('[role="tab"]'),
    ) as HTMLButtonElement[];
    tabs[2].click();
    fixture.detectChanges();

    expect(fixture.componentInstance.value()).toBe('settings');
    expect(tabs[2].getAttribute('aria-selected')).toBe('true');
  });
});
