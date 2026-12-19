import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { ZDialogComponent } from './dialog.component';

@Component({
  standalone: true,
  imports: [ZDialogComponent],
  template: `
    <z-dialog [(open)]="open" [title]="title()">
      <div data-testid="dialog-inner">Inhalt</div>
    </z-dialog>
  `,
})
class DialogHostComponent {
  readonly open = signal(true);
  readonly title = signal('Mein Stand');
}

describe('ZDialogComponent', () => {
  it('reserves bottom frame padding outside the scroll container so scrolled content never clips against the rounded bottom edge', async () => {
    await TestBed.configureTestingModule({
      imports: [DialogHostComponent],
    }).compileComponents();

    const fixture = TestBed.createComponent(DialogHostComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const panel = el.querySelector('[role="dialog"]') as HTMLElement | null;
    const scrollBody = el.querySelector('[data-testid="z-dialog-body"]') as HTMLElement | null;

    expect(panel).not.toBeNull();
    expect(scrollBody).not.toBeNull();
    expect(panel?.className).toContain('pb-[calc(1rem+env(safe-area-inset-bottom,0px))]');
    expect(scrollBody?.className).toContain('overflow-y-auto');
    expect(scrollBody?.className).toContain('pb-2');
  });

  it('closes when Escape is pressed', async () => {
    await TestBed.configureTestingModule({
      imports: [DialogHostComponent],
    }).compileComponents();

    const fixture = TestBed.createComponent(DialogHostComponent);
    fixture.detectChanges();
    await fixture.whenStable();

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fixture.detectChanges();

    expect(fixture.componentInstance.open()).toBe(false);
    expect((fixture.nativeElement as HTMLElement).querySelector('[role="dialog"]')).toBeNull();
  });
});
