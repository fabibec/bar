import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, DestroyRef, inject, type OnInit, signal } from '@angular/core';
import { Router } from '@angular/router';
import {
  Check,
  Delete,
  Lock,
  LucideAngularModule,
  Minus,
  ReceiptText,
  RefreshCw,
  Search,
  Wallet,
  X,
} from 'lucide-angular';
import type { DirectoryUserDto } from '../../core/api.models';
import { AuthService } from '../../core/auth.service';
import {
  type ActivityLogDto,
  type DrinkCategoryDto,
  type DrinkDto,
  type DrinkEntryDto,
  DrinksService,
  extractErrorMessage,
  formatEur,
  formatRelativeTime,
  formatShortDate,
  type MemberStandDto,
  type ResolvedDrinkIcon,
  resolveDrinkIcon,
  safeHexColor,
} from '../../core/drinks.service';
import { LoggerService } from '../../core/logger.service';
import { ToastService } from '../../core/toast.service';
import { UserService } from '../../core/user.service';
import {
  ZAvatarComponent,
  ZBadgeComponent,
  ZButtonComponent,
  ZCardComponent,
  ZDialogComponent,
  ZInputDirective,
  ZSkeletonComponent,
} from '../../shared/components';

export const KIOSK_IDLE_RESET_MS = 20_000;
const MIN_PIN_LENGTH = 4;
const MAX_PIN_LENGTH = 8;
const MEMBER_SEARCH_THRESHOLD = 10;

@Component({
  selector: 'app-kiosk',
  standalone: true,
  imports: [
    LucideAngularModule,
    ZAvatarComponent,
    ZBadgeComponent,
    ZButtonComponent,
    ZCardComponent,
    ZDialogComponent,
    ZInputDirective,
    ZSkeletonComponent,
  ],
  templateUrl: './kiosk.html',
})
export class KioskComponent implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly userService = inject(UserService);
  private readonly drinksService = inject(DrinksService);
  private readonly toast = inject(ToastService);
  private readonly logger = inject(LoggerService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  private idleTimer: ReturnType<typeof setTimeout> | null = null;
  private countdownInterval: ReturnType<typeof setInterval> | null = null;
  private standRequestSeq = 0;

  protected readonly icons = {
    lock: Lock,
    minus: Minus,
    delete: Delete,
    refresh: RefreshCw,
    search: Search,
    wallet: Wallet,
    receipt: ReceiptText,
    check: Check,
    close: X,
  };

  protected readonly keypadRows: readonly (readonly string[])[] = [
    ['1', '2', '3'],
    ['4', '5', '6'],
    ['7', '8', '9'],
  ];

  protected readonly formatEur = formatEur;
  protected readonly formatRelativeTime = formatRelativeTime;
  protected readonly formatShortDate = formatShortDate;
  protected readonly safeHexColor = safeHexColor;
  protected readonly barName = this.auth.barName;
  protected readonly minPinLength = MIN_PIN_LENGTH;
  protected readonly maxPinLength = MAX_PIN_LENGTH;

  protected readonly directory = signal<DirectoryUserDto[]>([]);
  protected readonly categories = signal<DrinkCategoryDto[]>([]);
  protected readonly drinks = signal<DrinkDto[]>([]);
  protected readonly latestTicker = signal<string | null>(null);

  protected readonly loading = signal<boolean>(true);
  protected readonly loadError = signal<string | null>(null);

  protected readonly memberSearchQuery = signal<string>('');
  protected readonly selectedUserId = signal<number | null>(null);
  protected readonly selectedCategoryId = signal<number | null>(null);
  protected readonly idleSecondsLeft = signal<number>(KIOSK_IDLE_RESET_MS / 1000);
  protected readonly inFlightKeys = signal<ReadonlySet<string>>(new Set());

  protected readonly memberStand = signal<MemberStandDto | null>(null);
  protected readonly standLoading = signal<boolean>(false);
  protected readonly standError = signal<string | null>(null);
  protected readonly standDialogOpen = signal<boolean>(false);

  protected readonly exitDialogOpen = signal<boolean>(false);
  protected readonly pinValue = signal<string>('');
  protected readonly pinError = signal<string | null>(null);
  protected readonly pinSubmitting = signal<boolean>(false);

  protected readonly sortedUsers = computed<DirectoryUserDto[]>(() =>
    [...this.directory()].sort((a, b) => a.displayName.localeCompare(b.displayName, 'de')),
  );

  protected readonly showMemberSearch = computed<boolean>(
    () => this.sortedUsers().length > MEMBER_SEARCH_THRESHOLD,
  );

  protected readonly filteredUsers = computed<DirectoryUserDto[]>(() => {
    const query = this.memberSearchQuery().trim().toLowerCase();
    const users = this.sortedUsers();
    if (!query) {
      return users;
    }
    return users.filter((u) => u.displayName.toLowerCase().includes(query));
  });

  protected readonly selectedUser = computed<DirectoryUserDto | null>(() => {
    const id = this.selectedUserId();
    if (id === null) {
      return null;
    }
    return this.sortedUsers().find((u) => u.id === id) ?? null;
  });

  protected readonly sortedCategories = computed<DrinkCategoryDto[]>(() =>
    [...this.categories()].sort(
      (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'de'),
    ),
  );

  protected readonly visibleDrinks = computed<DrinkDto[]>(() => {
    const catId = this.selectedCategoryId();
    return [...this.drinks()]
      .filter((d) => d.active && (catId === null || d.categoryId === catId))
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'de'));
  });

  protected readonly pinSlots = computed<readonly boolean[]>(() => {
    const len = this.pinValue().length;
    const displayCount = Math.max(MIN_PIN_LENGTH, len);
    return Array.from({ length: displayCount }, (_, idx) => idx < len);
  });

  private readonly categoryMap = computed<Map<number, DrinkCategoryDto>>(() => {
    const map = new Map<number, DrinkCategoryDto>();
    for (const cat of this.categories()) {
      map.set(cat.id, cat);
    }
    return map;
  });

  constructor() {
    this.destroyRef.onDestroy(() => {
      this.clearIdleTimers();
      this.pinValue.set('');
    });
  }

  ngOnInit(): void {
    this.loadData();
  }

  protected loadData(): void {
    this.loading.set(true);
    this.loadError.set(null);

    this.userService.listDirectory().subscribe({
      next: (users) => {
        this.directory.set(Array.isArray(users) ? users : []);
      },
      error: (err) => {
        this.logger.warn('kiosk', 'directory_load_failed', { err });
        this.toast.error('Namen konnten nicht geladen werden.');
      },
    });

    this.drinksService.getCatalog(false).subscribe({
      next: (catalog) => {
        this.categories.set(Array.isArray(catalog.categories) ? catalog.categories : []);
        this.drinks.set(Array.isArray(catalog.drinks) ? catalog.drinks : []);
        this.loading.set(false);
      },
      error: (err) => {
        this.logger.error('kiosk', 'catalog_load_failed', { err });
        this.loadError.set(extractErrorMessage(err, 'Getränkekarte konnte nicht geladen werden.'));
        this.loading.set(false);
      },
    });

    this.refreshTicker();
  }

  protected onMemberSearchInput(event: Event): void {
    const target = event.target as HTMLInputElement;
    this.memberSearchQuery.set(target.value);
  }

  protected clearMemberSearch(): void {
    this.memberSearchQuery.set('');
  }

  protected selectMember(userId: number): void {
    if (this.selectedUserId() === userId) {
      this.clearSelection();
      return;
    }
    this.standDialogOpen.set(false);
    this.memberStand.set(null);
    this.standError.set(null);
    this.selectedUserId.set(userId);
    this.selectedCategoryId.set(null);
    this.resetIdleTimer();
    this.loadMemberStand(userId);
  }

  protected clearSelection(): void {
    this.standRequestSeq += 1;
    this.selectedUserId.set(null);
    this.selectedCategoryId.set(null);
    this.memberStand.set(null);
    this.standLoading.set(false);
    this.standError.set(null);
    this.standDialogOpen.set(false);
    this.memberSearchQuery.set('');
    this.clearIdleTimers();
  }

  protected selectCategory(categoryId: number | null): void {
    this.selectedCategoryId.set(categoryId);
    if (this.selectedUserId() !== null) {
      this.resetIdleTimer();
    }
  }

  protected openStandDialog(): void {
    const userId = this.selectedUserId();
    if (userId === null) {
      return;
    }
    this.resetIdleTimer();
    this.standDialogOpen.set(true);
    this.loadMemberStand(userId);
  }

  protected onStandDialogOpenChange(open: boolean): void {
    this.standDialogOpen.set(open);
    if (this.selectedUserId() !== null) {
      this.resetIdleTimer();
    }
  }

  protected onStandInteraction(): void {
    if (this.selectedUserId() !== null) {
      this.resetIdleTimer();
    }
  }

  protected retryLoadStand(): void {
    const userId = this.selectedUserId();
    if (userId !== null) {
      this.resetIdleTimer();
      this.loadMemberStand(userId);
    }
  }

  protected categoryColor(categoryId: number): string {
    return safeHexColor(this.categoryMap().get(categoryId)?.color, '#007aff');
  }

  protected iconFor(drink: DrinkDto): ResolvedDrinkIcon {
    return resolveDrinkIcon(drink.icon);
  }

  protected isInFlight(drinkId: number, delta: 1 | -1): boolean {
    return this.inFlightKeys().has(`${drinkId}:${delta}`);
  }

  protected bookDrink(drink: DrinkDto, delta: 1 | -1, event?: Event): void {
    event?.stopPropagation();
    const targetUserId = this.selectedUserId();
    if (targetUserId === null) {
      this.toast.info('Bitte zuerst deinen Namen wählen.');
      return;
    }

    this.resetIdleTimer();

    const key = `${drink.id}:${delta}`;
    if (this.inFlightKeys().has(key)) {
      return;
    }
    this.setInFlight(key, true);

    this.drinksService
      .createEntry({
        targetUserId,
        drinkId: drink.id,
        quantity: delta,
        source: 'KIOSK',
      })
      .subscribe({
        next: (entry) => {
          this.setInFlight(key, false);
          this.latestTicker.set(this.formatTickerFromEntry(entry));
          this.showUndoToast(entry);
          this.refreshTicker();
          if (this.selectedUserId() === entry.targetUserId) {
            this.loadMemberStand(entry.targetUserId);
            this.resetIdleTimer();
          }
        },
        error: (err) => {
          this.setInFlight(key, false);
          this.logger.warn('kiosk', 'book_drink_failed', { err, drinkId: drink.id, delta });
          this.toast.error(extractErrorMessage(err, 'Buchung fehlgeschlagen.'));
        },
      });
  }

  protected openExitDialog(): void {
    this.pinValue.set('');
    this.pinError.set(null);
    this.exitDialogOpen.set(true);
  }

  protected onExitDialogOpenChange(open: boolean): void {
    this.exitDialogOpen.set(open);
    if (!open) {
      this.pinValue.set('');
      this.pinError.set(null);
    }
  }

  protected pressDigit(digit: string): void {
    if (this.pinSubmitting()) {
      return;
    }
    if (!/^\d$/.test(digit)) {
      return;
    }
    this.pinError.set(null);
    this.pinValue.update((current) =>
      current.length < MAX_PIN_LENGTH ? current + digit : current,
    );
  }

  protected pressBackspace(): void {
    if (this.pinSubmitting()) {
      return;
    }
    this.pinError.set(null);
    this.pinValue.update((current) => current.slice(0, -1));
  }

  protected clearPin(): void {
    if (this.pinSubmitting()) {
      return;
    }
    this.pinError.set(null);
    this.pinValue.set('');
  }

  protected submitPin(): void {
    if (this.pinSubmitting()) {
      return;
    }
    const candidate = this.pinValue();
    if (candidate.length < MIN_PIN_LENGTH || candidate.length > MAX_PIN_LENGTH) {
      this.pinError.set(`Bitte ${MIN_PIN_LENGTH}–${MAX_PIN_LENGTH} Ziffern eingeben.`);
      return;
    }

    // Clear raw PIN from state immediately before/after dispatch so it never lingers.
    this.pinValue.set('');
    this.pinError.set(null);
    this.pinSubmitting.set(true);

    this.drinksService.verifyKioskPin(candidate).subscribe({
      next: (res) => {
        this.pinSubmitting.set(false);
        if (!res.pinConfigured || res.valid) {
          this.exitDialogOpen.set(false);
          this.standDialogOpen.set(false);
          this.clearIdleTimers();
          const targetRoute = this.auth.isKioskOnly() ? '/login' : '/dashboard';
          void this.router.navigateByUrl(targetRoute);
          return;
        }
        const remaining = res.attemptsRemaining;
        if (typeof remaining === 'number') {
          this.pinError.set(
            remaining === 1
              ? 'Falscher PIN. Noch 1 Versuch übrig.'
              : `Falscher PIN. Noch ${remaining} Versuche übrig.`,
          );
        } else {
          this.pinError.set('Falscher PIN. Bitte erneut versuchen.');
        }
      },
      error: (err) => {
        this.pinSubmitting.set(false);
        this.logger.warn('kiosk', 'pin_verify_failed', {
          status: err instanceof HttpErrorResponse ? err.status : 'unknown',
        });
        if (err instanceof HttpErrorResponse && err.status === 429) {
          this.pinError.set('Zu viele Fehlversuche. Bitte später erneut versuchen.');
          return;
        }
        this.pinError.set(extractErrorMessage(err, 'PIN konnte nicht geprüft werden.'));
      },
    });
  }

  private loadMemberStand(userId: number): void {
    const seq = ++this.standRequestSeq;
    this.standLoading.set(true);
    this.standError.set(null);

    this.drinksService.getMemberStand(userId).subscribe({
      next: (stand) => {
        if (seq !== this.standRequestSeq || this.selectedUserId() !== userId) {
          return;
        }
        this.memberStand.set(stand);
        this.standLoading.set(false);
      },
      error: (err) => {
        if (seq !== this.standRequestSeq || this.selectedUserId() !== userId) {
          return;
        }
        this.standLoading.set(false);
        this.standError.set(extractErrorMessage(err, 'Stand konnte nicht geladen werden.'));
        this.logger.warn('kiosk', 'member_stand_load_failed', { err, userId });
      },
    });
  }

  private refreshTicker(): void {
    this.drinksService.listActivity({ limit: 1, category: 'DRINK' }).subscribe({
      next: (rows: ActivityLogDto[]) => {
        const latest = rows[0];
        if (!latest) {
          return;
        }
        const target = latest.targetDisplayName ? ` · ${latest.targetDisplayName}` : '';
        this.latestTicker.set(`${latest.summary}${target}`);
      },
      error: (err) => {
        this.logger.warn('kiosk', 'ticker_load_failed', { err });
      },
    });
  }

  private formatTickerFromEntry(entry: DrinkEntryDto): string {
    const qtyPrefix = entry.quantity > 0 ? `+${entry.quantity}×` : `${entry.quantity}×`;
    return `${qtyPrefix} ${entry.label} · ${entry.targetDisplayName}`;
  }

  private showUndoToast(entry: DrinkEntryDto): void {
    const qtyPrefix = entry.quantity > 0 ? `+${entry.quantity}×` : `${entry.quantity}×`;
    const message = `${qtyPrefix} ${entry.label} für ${entry.targetDisplayName}`;
    this.toast.showUndo(message, () => this.undoEntry(entry.id, entry.targetUserId), 5000);
  }

  private undoEntry(entryId: number, targetUserId: number): void {
    this.drinksService.deleteEntry(entryId).subscribe({
      next: () => {
        this.toast.info('Buchung rückgängig gemacht.');
        this.refreshTicker();
        if (this.selectedUserId() === targetUserId) {
          this.loadMemberStand(targetUserId);
          this.resetIdleTimer();
        }
      },
      error: (err) => {
        this.logger.warn('kiosk', 'undo_entry_failed', { err, entryId });
        this.toast.error(extractErrorMessage(err, 'Rückgängig fehlgeschlagen.'));
      },
    });
  }

  private resetIdleTimer(): void {
    this.clearIdleTimers();
    this.idleSecondsLeft.set(Math.floor(KIOSK_IDLE_RESET_MS / 1000));

    this.countdownInterval = setInterval(() => {
      this.idleSecondsLeft.update((s) => (s > 1 ? s - 1 : 0));
    }, 1000);

    this.idleTimer = setTimeout(() => {
      this.clearSelection();
    }, KIOSK_IDLE_RESET_MS);
  }

  private clearIdleTimers(): void {
    if (this.idleTimer !== null) {
      clearTimeout(this.idleTimer);
      this.idleTimer = null;
    }
    if (this.countdownInterval !== null) {
      clearInterval(this.countdownInterval);
      this.countdownInterval = null;
    }
  }

  private setInFlight(key: string, active: boolean): void {
    this.inFlightKeys.update((current) => {
      const next = new Set(current);
      if (active) {
        next.add(key);
      } else {
        next.delete(key);
      }
      return next;
    });
  }
}
