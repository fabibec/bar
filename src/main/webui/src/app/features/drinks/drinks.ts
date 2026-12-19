import { Component, computed, inject, type OnInit, signal } from '@angular/core';
import {
  ChevronDown,
  ChevronUp,
  History,
  LucideAngularModule,
  Minus,
  Plus,
  RefreshCw,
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
  MAX_CUSTOM_LABEL_LENGTH,
  MAX_ENTRY_NOTE_LENGTH,
  parseEurToCents,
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

const ACTIVITY_LIMIT = 10;

@Component({
  selector: 'app-drinks',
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
  templateUrl: './drinks.html',
})
export class DrinksComponent implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly userService = inject(UserService);
  private readonly drinksService = inject(DrinksService);
  private readonly toast = inject(ToastService);
  private readonly logger = inject(LoggerService);

  protected readonly icons = {
    plus: Plus,
    minus: Minus,
    refresh: RefreshCw,
    history: History,
    chevronDown: ChevronDown,
    chevronUp: ChevronUp,
  };

  protected readonly formatEur = formatEur;
  protected readonly formatRelativeTime = formatRelativeTime;
  protected readonly safeHexColor = safeHexColor;
  protected readonly maxLabelLength = MAX_CUSTOM_LABEL_LENGTH;
  protected readonly maxNoteLength = MAX_ENTRY_NOTE_LENGTH;

  protected readonly directory = signal<DirectoryUserDto[]>([]);
  protected readonly categories = signal<DrinkCategoryDto[]>([]);
  protected readonly drinks = signal<DrinkDto[]>([]);
  protected readonly activities = signal<ActivityLogDto[]>([]);

  protected readonly loading = signal<boolean>(true);
  protected readonly loadError = signal<string | null>(null);
  protected readonly activityExpanded = signal<boolean>(true);

  protected readonly selectedUserId = signal<number | null>(null);
  protected readonly selectedCategoryId = signal<number | null>(null);
  protected readonly inFlightKeys = signal<ReadonlySet<string>>(new Set());

  protected readonly customDialogOpen = signal<boolean>(false);
  protected readonly customLabel = signal<string>('');
  protected readonly customPriceRaw = signal<string>('');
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
    return [...this.drinks()]
      .filter((d) => d.active && (catId === null || d.categoryId === catId))
      .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name, 'de'));
  });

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
        this.loading.set(false);
      },
      error: (err) => {
        this.logger.error('drinks', 'catalog_load_failed', { err });
        this.loadError.set(extractErrorMessage(err, 'Getränkekarte konnte nicht geladen werden.'));
        this.loading.set(false);
      },
    });

    this.loadActivity();
  }

  protected loadActivity(): void {
    this.drinksService.listActivity({ limit: ACTIVITY_LIMIT, category: 'DRINK' }).subscribe({
      next: (rows) => {
        this.activities.set(Array.isArray(rows) ? rows : []);
      },
      error: (err) => {
        this.logger.warn('drinks', 'activity_load_failed', { err });
      },
    });
  }

  protected selectUser(userId: number): void {
    this.selectedUserId.set(userId);
  }

  protected resetToSelf(): void {
    const myId = this.currentUserId();
    if (myId !== null) {
      this.selectedUserId.set(myId);
    }
  }

  protected selectCategory(categoryId: number | null): void {
    this.selectedCategoryId.set(categoryId);
  }

  protected categoryColor(categoryId: number): string {
    return safeHexColor(this.categoryMap().get(categoryId)?.color, '#007aff');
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
        quantity: 1,
        source: 'APP',
        note: rawNote.length > 0 ? rawNote : null,
      })
      .subscribe({
        next: (entry) => {
          this.customSubmitting.set(false);
          this.customDialogOpen.set(false);
          this.showBookingUndoToast(entry);
          this.loadActivity();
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

    this.toast.showUndo(message, () => this.undoEntry(entry.id), 5000);
  }

  private undoEntry(entryId: number): void {
    this.drinksService.deleteEntry(entryId).subscribe({
      next: () => {
        this.toast.info('Buchung rückgängig gemacht.');
        this.loadActivity();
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
