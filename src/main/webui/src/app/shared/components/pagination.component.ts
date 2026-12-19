import { Component, computed, effect, input, model } from '@angular/core';
import { ChevronLeft, ChevronRight, LucideAngularModule } from 'lucide-angular';
import { cn } from '../utils/cn';

type PaginationSlot =
  { type: 'page'; page: number; key: string } | { type: 'ellipsis'; key: string };

@Component({
  selector: 'z-pagination',
  standalone: true,
  imports: [LucideAngularModule],
  host: {
    class: 'block',
  },
  template: `
    @if (totalPages() > 1 || alwaysShowStatus()) {
      <div [class]="containerClass()">
        <p
          data-testid="pagination-status"
          class="text-[13px] text-[var(--text-muted)] tabular-nums"
        >
          @if (safeTotalItems() === 0) {
            0 {{ itemLabel() }}
          } @else {
            {{ rangeStart() }}–{{ rangeEnd() }} von {{ safeTotalItems() }} {{ itemLabel() }}
          }
        </p>

        @if (totalPages() > 1) {
          <nav aria-label="Seitennavigation" class="flex items-center gap-1">
            <button
              type="button"
              data-testid="pagination-prev"
              aria-label="Vorherige Seite"
              [disabled]="currentPage() <= 1"
              (click)="goToPage(currentPage() - 1)"
              class="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 text-[var(--text)] transition-colors hover:bg-[var(--surface-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--text)]/40 disabled:pointer-events-none disabled:opacity-40 cursor-pointer"
            >
              <lucide-icon [img]="prevIcon" [size]="16" />
            </button>

            @for (slot of visibleSlots(); track slot.key) {
              @if (slot.type === 'ellipsis') {
                <span
                  data-testid="pagination-ellipsis"
                  aria-hidden="true"
                  class="inline-flex min-h-[36px] min-w-[28px] items-center justify-center text-[13px] text-[var(--text-muted)] select-none"
                >
                  …
                </span>
              } @else {
                <button
                  type="button"
                  [attr.data-testid]="'pagination-page-' + slot.page"
                  [attr.aria-label]="'Seite ' + slot.page"
                  [attr.aria-current]="slot.page === currentPage() ? 'page' : null"
                  (click)="goToPage(slot.page)"
                  [class]="pageButtonClass(slot.page)"
                >
                  {{ slot.page }}
                </button>
              }
            }

            <button
              type="button"
              data-testid="pagination-next"
              aria-label="Nächste Seite"
              [disabled]="currentPage() >= totalPages()"
              (click)="goToPage(currentPage() + 1)"
              class="inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-md border border-[var(--border)] bg-[var(--surface)] px-2 text-[var(--text)] transition-colors hover:bg-[var(--surface-muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--text)]/40 disabled:pointer-events-none disabled:opacity-40 cursor-pointer"
            >
              <lucide-icon [img]="nextIcon" [size]="16" />
            </button>
          </nav>
        }
      </div>
    }
  `,
})
export class ZPaginationComponent {
  readonly totalItems = input.required<number>();
  readonly pageSize = input<number>(10);
  readonly page = model<number>(1);
  readonly itemLabel = input<string>('Einträge');
  readonly alwaysShowStatus = input<boolean>(false);
  readonly class = input<string>('');

  protected readonly prevIcon = ChevronLeft;
  protected readonly nextIcon = ChevronRight;

  protected readonly safeTotalItems = computed(() => {
    const raw = this.totalItems();
    return Number.isFinite(raw) ? Math.max(0, Math.floor(raw)) : 0;
  });

  protected readonly safePageSize = computed(() => {
    const raw = this.pageSize();
    return Number.isFinite(raw) ? Math.max(1, Math.floor(raw)) : 10;
  });

  protected readonly totalPages = computed(() =>
    Math.max(1, Math.ceil(this.safeTotalItems() / this.safePageSize())),
  );

  protected readonly currentPage = computed(() => {
    const raw = this.page();
    const normalized = Number.isFinite(raw) ? Math.floor(raw) : 1;
    return Math.min(Math.max(1, normalized), this.totalPages());
  });

  protected readonly rangeStart = computed(() => {
    if (this.safeTotalItems() === 0) {
      return 0;
    }
    return (this.currentPage() - 1) * this.safePageSize() + 1;
  });

  protected readonly rangeEnd = computed(() => {
    if (this.safeTotalItems() === 0) {
      return 0;
    }
    return Math.min(this.safeTotalItems(), this.currentPage() * this.safePageSize());
  });

  protected readonly visibleSlots = computed<PaginationSlot[]>(() => {
    const total = this.totalPages();
    const current = this.currentPage();

    if (total <= 5) {
      return Array.from({ length: total }, (_, idx) => ({
        type: 'page' as const,
        page: idx + 1,
        key: `page-${idx + 1}`,
      }));
    }

    const slots: PaginationSlot[] = [{ type: 'page', page: 1, key: 'page-1' }];

    if (current <= 3) {
      for (let p = 2; p <= 4; p++) {
        slots.push({ type: 'page', page: p, key: `page-${p}` });
      }
      slots.push({ type: 'ellipsis', key: 'ellipsis-end' });
    } else if (current >= total - 2) {
      slots.push({ type: 'ellipsis', key: 'ellipsis-start' });
      for (let p = total - 3; p <= total - 1; p++) {
        slots.push({ type: 'page', page: p, key: `page-${p}` });
      }
    } else {
      slots.push({ type: 'ellipsis', key: 'ellipsis-start' });
      for (let p = current - 1; p <= current + 1; p++) {
        slots.push({ type: 'page', page: p, key: `page-${p}` });
      }
      slots.push({ type: 'ellipsis', key: 'ellipsis-end' });
    }

    slots.push({ type: 'page', page: total, key: `page-${total}` });
    return slots;
  });

  protected readonly containerClass = computed(() =>
    cn('flex flex-wrap items-center justify-between gap-2 pt-3', this.class()),
  );

  constructor() {
    effect(() => {
      const clamped = this.currentPage();
      if (this.page() !== clamped) {
        this.page.set(clamped);
      }
    });
  }

  protected goToPage(target: number): void {
    const clamped = Math.min(Math.max(1, target), this.totalPages());
    if (clamped !== this.page()) {
      this.page.set(clamped);
    }
  }

  protected pageButtonClass(pageNum: number): string {
    const active = pageNum === this.currentPage();
    return cn(
      'inline-flex min-h-[36px] min-w-[36px] items-center justify-center rounded-md border px-2.5 text-[13px] font-medium tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--text)]/40 cursor-pointer select-none',
      active
        ? 'border-transparent bg-[var(--accent)] text-[var(--accent-foreground)]'
        : 'border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:bg-[var(--surface-muted)]',
    );
  }
}
