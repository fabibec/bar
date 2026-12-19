import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { ZPaginationComponent } from './pagination.component';

@Component({
  standalone: true,
  imports: [ZPaginationComponent],
  template: `
    <z-pagination
      [totalItems]="totalItems()"
      [pageSize]="pageSize()"
      [(page)]="page"
      [itemLabel]="itemLabel()"
      [alwaysShowStatus]="alwaysShowStatus()"
    />
  `,
})
class PaginationHostComponent {
  readonly totalItems = signal(22);
  readonly pageSize = signal(10);
  readonly page = signal(1);
  readonly itemLabel = signal('Einträge');
  readonly alwaysShowStatus = signal(false);
}

describe('ZPaginationComponent', () => {
  async function setup(initial?: {
    totalItems?: number;
    pageSize?: number;
    page?: number;
    itemLabel?: string;
    alwaysShowStatus?: boolean;
  }) {
    await TestBed.configureTestingModule({
      imports: [PaginationHostComponent],
    }).compileComponents();

    const fixture = TestBed.createComponent(PaginationHostComponent);
    const host = fixture.componentInstance;
    if (initial?.totalItems !== undefined) {
      host.totalItems.set(initial.totalItems);
    }
    if (initial?.pageSize !== undefined) {
      host.pageSize.set(initial.pageSize);
    }
    if (initial?.page !== undefined) {
      host.page.set(initial.page);
    }
    if (initial?.itemLabel !== undefined) {
      host.itemLabel.set(initial.itemLabel);
    }
    if (initial?.alwaysShowStatus !== undefined) {
      host.alwaysShowStatus.set(initial.alwaysShowStatus);
    }
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, host, el: fixture.nativeElement as HTMLElement };
  }

  it('renders range summary, page buttons, and navigates via prev/next with boundary disabling', async () => {
    const { fixture, host, el } = await setup({ totalItems: 22, pageSize: 10, page: 1 });

    const status = el.querySelector('[data-testid="pagination-status"]');
    expect(status?.textContent?.trim()).toBe('1–10 von 22 Einträge');

    const prev = el.querySelector('[data-testid="pagination-prev"]') as HTMLButtonElement;
    const next = el.querySelector('[data-testid="pagination-next"]') as HTMLButtonElement;
    expect(prev.disabled).toBe(true);
    expect(next.disabled).toBe(false);

    const pageButtons = Array.from(
      el.querySelectorAll<HTMLButtonElement>('[data-testid^="pagination-page-"]'),
    );
    expect(pageButtons.map((btn) => btn.textContent?.trim())).toEqual(['1', '2', '3']);
    expect(pageButtons[0].getAttribute('aria-current')).toBe('page');

    next.click();
    fixture.detectChanges();
    expect(host.page()).toBe(2);
    expect(el.querySelector('[data-testid="pagination-status"]')?.textContent?.trim()).toBe(
      '11–20 von 22 Einträge',
    );
    expect(prev.disabled).toBe(false);
    expect(next.disabled).toBe(false);

    next.click();
    fixture.detectChanges();
    expect(host.page()).toBe(3);
    expect(el.querySelector('[data-testid="pagination-status"]')?.textContent?.trim()).toBe(
      '21–22 von 22 Einträge',
    );
    expect(next.disabled).toBe(true);

    prev.click();
    fixture.detectChanges();
    expect(host.page()).toBe(2);
  });

  it('renders smart ellipsis slots when totalPages exceeds 5', async () => {
    const { fixture, host, el } = await setup({ totalItems: 100, pageSize: 10, page: 1 });

    const getSlotLabels = () =>
      Array.from(
        el.querySelectorAll(
          '[data-testid^="pagination-page-"], [data-testid="pagination-ellipsis"]',
        ),
      ).map((node) => node.textContent?.trim());

    expect(getSlotLabels()).toEqual(['1', '2', '3', '4', '…', '10']);

    host.page.set(5);
    fixture.detectChanges();
    expect(getSlotLabels()).toEqual(['1', '…', '4', '5', '6', '…', '10']);

    host.page.set(9);
    fixture.detectChanges();
    expect(getSlotLabels()).toEqual(['1', '…', '7', '8', '9', '10']);
  });

  it('auto-clamps page when totalItems shrinks below the current page', async () => {
    const { fixture, host, el } = await setup({ totalItems: 50, pageSize: 10, page: 5 });
    expect(host.page()).toBe(5);

    host.totalItems.set(15);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(host.page()).toBe(2);
    expect(el.querySelector('[data-testid="pagination-status"]')?.textContent?.trim()).toBe(
      '11–15 von 15 Einträge',
    );
  });

  it('hides pagination controls when totalPages <= 1 and optionally shows status text', async () => {
    const { fixture, host, el } = await setup({
      totalItems: 8,
      pageSize: 10,
      page: 1,
      alwaysShowStatus: false,
    });

    expect(el.querySelector('[data-testid="pagination-prev"]')).toBeNull();
    expect(el.querySelector('[data-testid="pagination-next"]')).toBeNull();
    expect(el.querySelector('[data-testid="pagination-status"]')).toBeNull();

    host.alwaysShowStatus.set(true);
    fixture.detectChanges();

    expect(el.querySelector('[data-testid="pagination-prev"]')).toBeNull();
    expect(el.querySelector('[data-testid="pagination-status"]')?.textContent?.trim()).toBe(
      '1–8 von 8 Einträge',
    );
  });

  it('handles zero items and invalid pageSize safely', async () => {
    const { host, el } = await setup({
      totalItems: 0,
      pageSize: 0,
      page: 3,
      itemLabel: 'Rechnungen',
      alwaysShowStatus: true,
    });

    expect(host.page()).toBe(1);
    expect(el.querySelector('[data-testid="pagination-status"]')?.textContent?.trim()).toBe(
      '0 Rechnungen',
    );
    expect(el.querySelector('[data-testid="pagination-prev"]')).toBeNull();
  });
});
