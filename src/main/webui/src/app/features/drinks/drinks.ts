import { Component, computed, inject, type OnInit, signal } from '@angular/core';
import {
  Check,
  ChevronDown,
  ChevronUp,
  History,
  LucideAngularModule,
  Minus,
  Plus,
  ReceiptText,
  RefreshCw,
  Search,
  Star,
  Users,
  Wallet,
  X,
} from 'lucide-angular';
import type { DirectoryUserDto } from '../../core/api.models';
import { AuthService } from '../../core/auth.service';
import {
  type ActivityLogDto,
  buildFavoriteDrinks,
  buildOpenDrinkCounts,
  type DrinkCategoryDto,
  type DrinkDto,
  type DrinkEntryDto,
  DrinksService,
  extractErrorMessage,
  formatEur,
  formatRelativeTime,
  formatShortDate,
  MAX_CUSTOM_LABEL_LENGTH,
  MAX_ENTRY_NOTE_LENGTH,
  type MemberStandDto,
  parseEurToCents,
  safeHexColor,
} from '../../core/drinks.service';
import { LoggerService } from '../../core/logger.service';
import { ToastService } from '../../core/toast.service';
import { UserService } from '../../core/user.service';
import {
  ZAlertComponent,
  ZAvatarComponent,
  ZBadgeComponent,
  ZButtonComponent,
  ZCardComponent,
  ZDialogComponent,
  ZEmptyComponent,
  ZInputDirective,
  ZPaginationComponent,
  ZSkeletonComponent,
} from '../../shared/components';

const ACTIVITY_LIMIT = 25;
const MIN_CUSTOM_QTY = 1;
const MAX_CUSTOM_QTY = 20;
const POSITIVE_INT_REGEX = /^\d+$/;
export const PERSON_PICKER_PAGE_SIZE = 8;
export const ACTIVITY_PAGE_SIZE = 5;

@Component({
  selector: 'app-drinks',
  standalone: true,
  imports: [
    LucideAngularModule,
    ZAlertComponent,
    ZAvatarComponent,
    ZBadgeComponent,
    ZButtonComponent,
    ZCardComponent,
    ZDialogComponent,
    ZEmptyComponent,
    ZInputDirective,
    ZPaginationComponent,
    ZSkeletonComponent,
  ],
  templateUrl: './drinks.html',
})
export class DrinksComponent implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly userService = inject(UserService);
  private readonly drinksService = inject(DrinksService);
  private readonly toast = inject(ToastService);
  private readonly logger = inject(LoggerService);

  private standRequestSeq = 0;

  protected readonly icons = {
    plus: Plus,
    minus: Minus,
    refresh: RefreshCw,
    history: History,
    chevronDown: ChevronDown,
    chevronUp: ChevronUp,
    users: Users,
    search: Search,
    star: Star,
    wallet: Wallet,
    receipt: ReceiptText,
    check: Check,
    close: X,
  };

  protected readonly formatEur = formatEur;
  protected readonly formatRelativeTime = formatRelativeTime;
  protected readonly formatShortDate = formatShortDate;
  protected readonly safeHexColor = safeHexColor;
  protected readonly maxLabelLength = MAX_CUSTOM_LABEL_LENGTH;
  protected readonly maxNoteLength = MAX_ENTRY_NOTE_LENGTH;
  protected readonly minCustomQty = MIN_CUSTOM_QTY;
  protected readonly maxCustomQty = MAX_CUSTOM_QTY;
  protected readonly personPageSize = PERSON_PICKER_PAGE_SIZE;
  protected readonly activityPageSize = ACTIVITY_PAGE_SIZE;

  protected readonly directory = signal<DirectoryUserDto[]>([]);
  protected readonly categories = signal<DrinkCategoryDto[]>([]);
  protected readonly drinks = signal<DrinkDto[]>([]);
  protected readonly popularDrinkIds = signal<number[]>([]);
  protected readonly activities = signal<ActivityLogDto[]>([]);

  protected readonly loading = signal<boolean>(true);
  protected readonly loadError = signal<string | null>(null);
  protected readonly activityExpanded = signal<boolean>(true);
  protected readonly activityPage = signal<number>(1);

  protected readonly selectedUserId = signal<number | null>(null);
  protected readonly selectedCategoryId = signal<number | null>(null);
  protected readonly inFlightKeys = signal<ReadonlySet<string>>(new Set());

  protected readonly personPickerOpen = signal<boolean>(false);
  protected readonly personSearchQuery = signal<string>('');
  protected readonly personPage = signal<number>(1);

  protected readonly memberStand = signal<MemberStandDto | null>(null);
  protected readonly standLoading = signal<boolean>(false);
  protected readonly standError = signal<string | null>(null);
  protected readonly standDialogOpen = signal<boolean>(false);

  protected readonly customDialogOpen = signal<boolean>(false);
  protected readonly customLabel = signal<string>('');
  protected readonly customPriceRaw = signal<string>('');
  protected readonly customQtyRaw = signal<string>('1');
  protected readonly customNote = signal<string>('');
  protected readonly customError = signal<string | null>(null);
  protected readonly customSubmitting = signal<boolean>(false);

  protected readonly currentUserId = computed<number | null>(
    () => this.auth.currentUser()?.id ?? null,
  );

  protected readonly selectableUsers = computed<DirectoryUserDto[]>(() => {
    const dir = [...this.directory()].sort((a, b) =>
      a.displayName.localeCompare(b.displayName, 'de'),
    );
    const me = this.auth.currentUser();
    if (!me) {
      return dir;
    }
    const existing = dir.find((u) => u.id === me.id);
    const others = dir.filter((u) => u.id !== me.id);
    const selfEntry: DirectoryUserDto = existing ?? {
      id: me.id,
      displayName: me.displayName,
      avatarColor: me.avatarColor,
    };
    return [selfEntry, ...others];
  });

  protected readonly filteredPickerUsers = computed<DirectoryUserDto[]>(() => {
    const query = this.personSearchQuery().trim().toLowerCase();
    const users = this.selectableUsers();
    if (!query) {
      return users;
    }
    return users.filter((u) => u.displayName.toLowerCase().includes(query));
  });

  protected readonly pagedPickerUsers = computed<DirectoryUserDto[]>(() => {
    const users = this.filteredPickerUsers();
    const totalPages = Math.max(1, Math.ceil(users.length / PERSON_PICKER_PAGE_SIZE));
    const page = Math.min(Math.max(1, this.personPage()), totalPages);
    const start = (page - 1) * PERSON_PICKER_PAGE_SIZE;
    return users.slice(start, start + PERSON_PICKER_PAGE_SIZE);
  });

  protected readonly pagedActivities = computed<ActivityLogDto[]>(() => {
    const items = this.activities();
    const totalPages = Math.max(1, Math.ceil(items.length / ACTIVITY_PAGE_SIZE));
    const page = Math.min(Math.max(1, this.activityPage()), totalPages);
    const start = (page - 1) * ACTIVITY_PAGE_SIZE;
    return items.slice(start, start + ACTIVITY_PAGE_SIZE);
  });

  protected readonly selectedUser = computed<DirectoryUserDto | null>(() => {
    const id = this.selectedUserId();
    if (id === null) {
      return null;
    }
    return this.selectableUsers().find((u) => u.id === id) ?? null;
  });

  protected readonly bookingForOther = computed<boolean>(() => {
    const targetId = this.selectedUserId();
    const myId = this.currentUserId();
    return targetId !== null && myId !== null && targetId !== myId;
  });

  protected readonly sortedCategories = computed<DrinkCategoryDto[]>(() =>
    [...this.categories()].sort(
      (a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'de'),
    ),
  );

  protected readonly visibleDrinks = computed<DrinkDto[]>(() => {
    const catId = this.selectedCategoryId();
    if (catId === null) {
      return buildFavoriteDrinks(
        this.drinks(),
        this.memberStand()?.favoriteDrinkIds,
        this.popularDrinkIds(),
      );
    }
    return [...this.drinks()]
      .filter((d) => d.active && d.categoryId === catId)
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'de'));
  });

  protected readonly openDrinkCounts = computed<Map<number, number>>(() =>
    buildOpenDrinkCounts(this.drinks(), this.memberStand()?.groupedOpenDrinks),
  );

  private readonly categoryMap = computed<Map<number, DrinkCategoryDto>>(() => {
    const map = new Map<number, DrinkCategoryDto>();
    for (const cat of this.categories()) {
      map.set(cat.id, cat);
    }
    return map;
  });

  ngOnInit(): void {
    const myId = this.currentUserId();
    if (myId !== null) {
      this.selectedUserId.set(myId);
    }
    this.loadInitialData();
  }

  protected loadInitialData(): void {
    this.loading.set(true);
    this.loadError.set(null);

    this.userService.listDirectory().subscribe({
      next: (users) => {
        this.directory.set(Array.isArray(users) ? users : []);
        if (this.selectedUserId() === null) {
          const fallback = this.currentUserId() ?? users[0]?.id ?? null;
          this.selectedUserId.set(fallback);
          if (fallback !== null) {
            this.loadMemberStand(fallback);
          }
        }
      },
      error: (err) => {
        this.logger.warn('drinks', 'directory_load_failed', { err });
        this.toast.error('Mitgliederliste konnte nicht geladen werden.');
      },
    });

    this.drinksService.getCatalog(false).subscribe({
      next: (catalog) => {
        this.categories.set(Array.isArray(catalog.categories) ? catalog.categories : []);
        this.drinks.set(Array.isArray(catalog.drinks) ? catalog.drinks : []);
        this.popularDrinkIds.set(
          Array.isArray(catalog.popularDrinkIds) ? catalog.popularDrinkIds : [],
        );
        this.loading.set(false);
      },
      error: (err) => {
        this.logger.error('drinks', 'catalog_load_failed', { err });
        this.loadError.set(extractErrorMessage(err, 'Getränkekarte konnte nicht geladen werden.'));
        this.loading.set(false);
      },
    });

    this.loadActivity();

    const initialUserId = this.selectedUserId();
    if (initialUserId !== null) {
      this.loadMemberStand(initialUserId);
    }
  }

  protected loadActivity(): void {
    this.drinksService.listActivity({ limit: ACTIVITY_LIMIT, category: 'DRINK' }).subscribe({
      next: (rows) => {
        this.activities.set(Array.isArray(rows) ? rows : []);
        this.activityPage.set(1);
      },
      error: (err) => {
        this.logger.warn('drinks', 'activity_load_failed', { err });
      },
    });
  }

  protected loadMemberStand(userId: number): void {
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
        this.logger.warn('drinks', 'member_stand_load_failed', { err, userId });
      },
    });
  }

  protected openPersonPicker(): void {
    this.personSearchQuery.set('');
    this.personPage.set(1);
    this.personPickerOpen.set(true);
  }

  protected onPersonSearchInput(event: Event): void {
    const target = event.target as HTMLInputElement;
    this.personSearchQuery.set(target.value);
    this.personPage.set(1);
  }

  protected clearPersonSearch(): void {
    this.personSearchQuery.set('');
    this.personPage.set(1);
  }

  protected selectUser(userId: number): void {
    const changed = this.selectedUserId() !== userId;
    this.selectedUserId.set(userId);
    this.personPickerOpen.set(false);
    this.personSearchQuery.set('');
    if (changed) {
      this.memberStand.set(null);
      this.standError.set(null);
    }
    this.loadMemberStand(userId);
  }

  protected resetToSelf(): void {
    const myId = this.currentUserId();
    if (myId !== null) {
      this.selectUser(myId);
    }
  }

  protected openStandDialog(): void {
    const userId = this.selectedUserId();
    if (userId === null) {
      return;
    }
    this.standDialogOpen.set(true);
    this.loadMemberStand(userId);
  }

  protected retryLoadStand(): void {
    const userId = this.selectedUserId();
    if (userId !== null) {
      this.loadMemberStand(userId);
    }
  }

  protected selectCategory(categoryId: number | null): void {
    this.selectedCategoryId.set(categoryId);
  }

  protected categoryColor(categoryId: number): string {
    return safeHexColor(this.categoryMap().get(categoryId)?.color, '#007aff');
  }

  protected openCountForDrink(drinkId: number): number {
    return this.openDrinkCounts().get(drinkId) ?? 0;
  }

  protected isInFlight(drinkId: number, delta: 1 | -1): boolean {
    return this.inFlightKeys().has(`${drinkId}:${delta}`);
  }

  protected bookDrink(drink: DrinkDto, delta: 1 | -1, event?: Event): void {
    event?.stopPropagation();
    const targetUserId = this.selectedUserId();
    if (targetUserId === null) {
      this.toast.warning('Bitte zuerst eine Person auswählen.');
      return;
    }
    if (delta < 0 && this.openCountForDrink(drink.id) <= 0) {
      return;
    }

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
        source: 'APP',
      })
      .subscribe({
        next: (entry) => {
          this.setInFlight(key, false);
          this.showBookingUndoToast(entry);
          this.loadActivity();
          if (this.selectedUserId() === entry.targetUserId) {
            this.loadMemberStand(entry.targetUserId);
          }
        },
        error: (err) => {
          this.setInFlight(key, false);
          this.logger.warn('drinks', 'book_drink_failed', { err, drinkId: drink.id, delta });
          this.toast.error(extractErrorMessage(err, 'Buchung fehlgeschlagen.'));
        },
      });
  }

  protected openCustomDialog(): void {
    this.customLabel.set('');
    this.customPriceRaw.set('');
    this.customQtyRaw.set('1');
    this.customNote.set('');
    this.customError.set(null);
    this.customDialogOpen.set(true);
  }

  protected onCustomLabelInput(event: Event): void {
    const target = event.target as HTMLInputElement;
    this.customLabel.set(target.value);
    if (this.customError()) {
      this.customError.set(null);
    }
  }

  protected onCustomPriceInput(event: Event): void {
    const target = event.target as HTMLInputElement;
    this.customPriceRaw.set(target.value);
    if (this.customError()) {
      this.customError.set(null);
    }
  }

  protected onCustomQtyInput(event: Event): void {
    const target = event.target as HTMLInputElement;
    this.customQtyRaw.set(target.value);
    if (this.customError()) {
      this.customError.set(null);
    }
  }

  protected onCustomNoteInput(event: Event): void {
    const target = event.target as HTMLInputElement;
    this.customNote.set(target.value);
  }

  protected submitCustomEntry(event?: Event): void {
    event?.preventDefault();
    if (this.customSubmitting()) {
      return;
    }

    const targetUserId = this.selectedUserId();
    if (targetUserId === null) {
      this.customError.set('Bitte zuerst eine Person auswählen.');
      return;
    }

    const label = this.customLabel().trim();
    if (!label || label.length > MAX_CUSTOM_LABEL_LENGTH) {
      this.customError.set(
        `Bitte eine Bezeichnung (1–${MAX_CUSTOM_LABEL_LENGTH} Zeichen) eingeben.`,
      );
      return;
    }

    const priceCents = parseEurToCents(this.customPriceRaw());
    if (priceCents === null) {
      this.customError.set('Bitte einen gültigen Betrag zwischen 0,01 € und 1.000,00 € eingeben.');
      return;
    }

    const rawQty = this.customQtyRaw().trim();
    const quantity = POSITIVE_INT_REGEX.test(rawQty) ? Number.parseInt(rawQty, 10) : Number.NaN;
    if (!Number.isSafeInteger(quantity) || quantity < MIN_CUSTOM_QTY || quantity > MAX_CUSTOM_QTY) {
      this.customError.set(
        `Bitte eine gültige Anzahl zwischen ${MIN_CUSTOM_QTY} und ${MAX_CUSTOM_QTY} eingeben.`,
      );
      return;
    }

    const rawNote = this.customNote().trim();
    if (rawNote.length > MAX_ENTRY_NOTE_LENGTH) {
      this.customError.set(`Die Notiz darf maximal ${MAX_ENTRY_NOTE_LENGTH} Zeichen lang sein.`);
      return;
    }

    this.customError.set(null);
    this.customSubmitting.set(true);

    this.drinksService
      .createEntry({
        targetUserId,
        customLabel: label,
        customPriceCents: priceCents,
        quantity,
        source: 'APP',
        note: rawNote.length > 0 ? rawNote : null,
      })
      .subscribe({
        next: (entry) => {
          this.customSubmitting.set(false);
          this.customDialogOpen.set(false);
          this.showBookingUndoToast(entry);
          this.loadActivity();
          if (this.selectedUserId() === entry.targetUserId) {
            this.loadMemberStand(entry.targetUserId);
          }
        },
        error: (err) => {
          this.customSubmitting.set(false);
          this.logger.warn('drinks', 'custom_entry_failed', { err });
          this.customError.set(
            extractErrorMessage(err, 'Eigener Betrag konnte nicht gebucht werden.'),
          );
        },
      });
  }

  protected toggleActivity(): void {
    this.activityExpanded.update((open) => !open);
  }

  private showBookingUndoToast(entry: DrinkEntryDto): void {
    const qtyPrefix = entry.quantity > 0 ? `+${entry.quantity}×` : `${entry.quantity}×`;
    const isSelf = entry.targetUserId === this.currentUserId();
    const message = isSelf
      ? `${qtyPrefix} ${entry.label}`
      : `${qtyPrefix} ${entry.label} für ${entry.targetDisplayName}`;

    this.toast.showUndo(message, () => this.undoEntry(entry.id, entry.targetUserId), 5000);
  }

  private undoEntry(entryId: number, targetUserId: number): void {
    this.drinksService.deleteEntry(entryId).subscribe({
      next: () => {
        this.toast.info('Buchung rückgängig gemacht.');
        this.loadActivity();
        if (this.selectedUserId() === targetUserId) {
          this.loadMemberStand(targetUserId);
        }
      },
      error: (err) => {
        this.logger.warn('drinks', 'undo_entry_failed', { err, entryId });
        this.toast.error(extractErrorMessage(err, 'Rückgängig fehlgeschlagen.'));
      },
    });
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
