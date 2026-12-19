import { Component, computed, inject, type OnInit, signal } from '@angular/core';
import {
  Check,
  Flame,
  KeyRound,
  LucideAngularModule,
  Pencil,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  UserCheck,
  X,
} from 'lucide-angular';
import { firstValueFrom } from 'rxjs';
import {
  type AppRole,
  type DeviceSnapshotDto,
  HEATING_BOUNDS,
  isValidShutdownTime,
  type UserDto,
} from '../../core/api.models';
import {
  ACTIVITY_CATEGORIES,
  type ActivityCategory,
  type ActivityLogDto,
  type BarSettingsDto,
  BillingService,
  type CategoryDto,
  centsToInputString,
  type DrinkDto,
  extractHttpErrorMessage,
  formatDateTime,
  formatEur,
  isSafePaypalUrl,
  isValidHexColor,
  isValidKioskPin,
  parseEurToCents,
} from '../../core/billing.service';
import { LoggerService } from '../../core/logger.service';
import { ToastService } from '../../core/toast.service';
import { UserService } from '../../core/user.service';
import {
  ZAlertComponent,
  ZAvatarComponent,
  ZBadgeComponent,
  type ZBadgeVariants,
  ZButtonComponent,
  ZCardComponent,
  ZCardContentDirective,
  ZCardDescriptionDirective,
  ZCardFooterDirective,
  ZCardHeaderDirective,
  ZCardTitleDirective,
  ZEmptyComponent,
  ZInputDirective,
  ZPaginationComponent,
  ZSelectDirective,
  ZSeparatorComponent,
  ZSkeletonComponent,
  ZSwitchComponent,
  type ZTabItem,
  ZTableBodyDirective,
  ZTableCellDirective,
  ZTableDirective,
  ZTableHeadDirective,
  ZTableHeaderDirective,
  ZTableRowDirective,
  ZTabsComponent,
} from '../../shared/components';

type ActivityFilter = 'ALL' | ActivityCategory;

const USERS_PAGE_SIZE = 10;
const DRINKS_PAGE_SIZE = 10;
const ACTIVITY_PAGE_SIZE = 12;

const CATEGORY_COLORS = [
  '#FF9500',
  '#007AFF',
  '#34C759',
  '#AF52DE',
  '#FF3B30',
  '#FF2D55',
  '#5856D6',
  '#00C7BE',
  '#8E8E93',
] as const;

const ASSIGNABLE_ROLES: readonly AppRole[] = [
  'member',
  'smarthome',
  'treasurer',
  'kiosk',
  'admin',
] as const;

const EXTRA_APPROVAL_ROLES: readonly AppRole[] = [
  'smarthome',
  'treasurer',
  'kiosk',
  'admin',
] as const;

const ROLE_LABELS: Record<AppRole, string> = {
  pending: 'Ausstehend',
  member: 'Mitglied',
  smarthome: 'Smarthome',
  treasurer: 'Kasse',
  kiosk: 'Kiosk',
  admin: 'Admin',
};

const ACTIVITY_LABELS: Record<ActivityFilter, string> = {
  ALL: 'Alle',
  DRINK: 'Getränke',
  INVOICE: 'Rechnungen',
  PAYMENT: 'Zahlungen',
  HEATING: 'Heizung',
  USER: 'Nutzer',
  SYSTEM: 'System',
};

@Component({
  selector: 'app-admin',
  standalone: true,
  imports: [
    LucideAngularModule,
    ZAlertComponent,
    ZAvatarComponent,
    ZBadgeComponent,
    ZButtonComponent,
    ZCardComponent,
    ZCardContentDirective,
    ZCardDescriptionDirective,
    ZCardFooterDirective,
    ZCardHeaderDirective,
    ZCardTitleDirective,
    ZEmptyComponent,
    ZInputDirective,
    ZPaginationComponent,
    ZSelectDirective,
    ZSeparatorComponent,
    ZSkeletonComponent,
    ZSwitchComponent,
    ZTableBodyDirective,
    ZTableCellDirective,
    ZTableDirective,
    ZTableHeadDirective,
    ZTableHeaderDirective,
    ZTableRowDirective,
    ZTabsComponent,
  ],
  template: `
    <section class="mx-auto max-w-4xl space-y-6">
      <header class="flex items-end justify-between gap-4">
        <div>
          <h1 class="text-[28px] font-bold tracking-tight text-[var(--text)]">Admin</h1>
          <p class="mt-0.5 text-[14px] text-[var(--text-muted)]">
            Nutzer, Getränkekatalog, Einstellungen und Prüfprotokoll
          </p>
        </div>
        <button
          z-button
          variant="ghost"
          size="icon"
          type="button"
          aria-label="Aktualisieren"
          [disabled]="loading()"
          (click)="loadAll()"
        >
          <lucide-icon [img]="refreshIcon" [size]="18" [class.animate-spin]="loading()" />
        </button>
      </header>

      <z-tabs [items]="tabs" [(value)]="activeTab" />

      @if (errorMessage()) {
        <z-alert variant="destructive" title="Daten konnten nicht geladen werden">
          <div class="mt-1 flex flex-wrap items-center justify-between gap-3">
            <span>{{ errorMessage() }}</span>
            <button z-button variant="outline" size="sm" type="button" (click)="loadAll()">
              Erneut laden
            </button>
          </div>
        </z-alert>
      }

      <!-- TAB 1: NUTZER -->
      @if (activeTab() === 'users') {
        <div class="space-y-5">
          @if (pendingUsers().length > 0) {
            <section class="space-y-3">
              <div class="flex items-center gap-2">
                <lucide-icon [img]="userCheckIcon" [size]="18" class="text-[var(--warning)]" />
                <h2 class="text-[17px] font-semibold text-[var(--text)]">
                  Warten auf Freigabe ({{ pendingUsers().length }})
                </h2>
              </div>

              <div class="grid gap-3 sm:grid-cols-2">
                @for (user of pendingUsers(); track user.id) {
                  <z-card
                    [padded]="false"
                    class="border-[var(--warning)]/40 bg-[var(--warning-soft)]/30"
                  >
                    <div z-card-header class="flex-row items-center gap-3 space-y-0">
                      <z-avatar [name]="user.displayName" [color]="user.avatarColor" size="md" />
                      <div class="min-w-0">
                        <p z-card-title class="truncate text-[15px]">
                          {{ user.displayName }}
                        </p>
                        <p z-card-description class="truncate text-[12px]">
                          {{ user.email ?? user.username }}
                        </p>
                      </div>
                    </div>

                    <div z-card-content class="pb-3">
                      <div class="flex flex-wrap gap-1.5">
                        @for (role of extraApprovalRoles; track role) {
                          <button
                            type="button"
                            (click)="toggleApprovalExtraRole(user.id, role)"
                            class="min-h-[36px] rounded-full px-3 py-1.5 text-[12px] font-medium transition-colors cursor-pointer"
                            [class]="
                              isApprovalRoleSelected(user.id, role)
                                ? 'bg-[var(--accent)] text-[var(--accent-foreground)]'
                                : 'bg-[var(--surface)] border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]'
                            "
                          >
                            + {{ roleLabel(role) }}
                          </button>
                        }
                      </div>
                    </div>

                    <div z-card-footer>
                      <button
                        z-button
                        variant="default"
                        size="sm"
                        class="w-full"
                        type="button"
                        [attr.data-testid]="'approve-user-' + user.id"
                        [disabled]="busyUserId() === user.id"
                        (click)="approveUser(user)"
                      >
                        Freigeben
                      </button>
                    </div>
                  </z-card>
                }
              </div>
            </section>
          }

          <section class="space-y-3">
            <div class="flex items-center justify-between gap-2">
              <h2 class="text-[17px] font-semibold text-[var(--text)]">
                Mitglieder ({{ activeMembers().length }})
              </h2>
              @if (memberSearch().trim().length > 0) {
                <span
                  data-testid="member-search-count"
                  class="text-[12px] text-[var(--text-muted)] tabular-nums"
                >
                  {{ filteredMembers().length }} von {{ activeMembers().length }} Mitgliedern
                </span>
              }
            </div>

            @if (loading() && users().length === 0) {
              <z-skeleton class="h-44 w-full rounded-[var(--radius-card)]" />
            } @else {
              <div class="relative">
                <span
                  aria-hidden="true"
                  class="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 inline-flex text-[var(--text-muted)]"
                >
                  <lucide-icon [img]="searchIcon" [size]="16" />
                </span>
                <input
                  z-input
                  type="search"
                  data-testid="member-search-input"
                  aria-label="Mitglied suchen"
                  placeholder="Nach Name, Benutzername oder E-Mail suchen…"
                  class="pl-10 pr-10"
                  [value]="memberSearch()"
                  (input)="onMemberSearchChange($any($event.target).value)"
                />
                @if (memberSearch().length > 0) {
                  <button
                    type="button"
                    data-testid="member-search-clear"
                    aria-label="Suche löschen"
                    (click)="clearMemberSearch()"
                    class="absolute right-2 top-1/2 -translate-y-1/2 flex h-8 w-8 items-center justify-center rounded-full text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)] cursor-pointer"
                  >
                    <lucide-icon [img]="clearIcon" [size]="15" />
                  </button>
                }
              </div>

              @if (filteredMembers().length === 0) {
                <z-empty
                  title="Keine Mitglieder gefunden"
                  [description]="
                    memberSearch().trim().length > 0
                      ? 'Keine Mitglieder für „' + memberSearch().trim() + '“ gefunden.'
                      : 'Es sind aktuell keine aktiven Mitglieder vorhanden.'
                  "
                />
              } @else {
                <z-card [padded]="false" class="overflow-hidden">
                  <div class="overflow-x-auto">
                    <table z-table data-testid="members-table">
                      <thead z-table-header>
                        <tr z-table-row class="hover:bg-transparent">
                          <th z-table-head>Mitglied</th>
                          <th z-table-head>Rollen</th>
                          <th z-table-head class="text-right">Aktiv</th>
                        </tr>
                      </thead>
                      <tbody z-table-body>
                        @for (user of paginatedMembers(); track user.id) {
                          <tr z-table-row>
                            <td z-table-cell class="min-w-[200px]">
                              <div class="flex min-w-0 items-center gap-3">
                                <z-avatar
                                  [name]="user.displayName"
                                  [color]="user.avatarColor"
                                  size="md"
                                />
                                <div class="min-w-0">
                                  <div class="flex items-center gap-2">
                                    <p class="truncate text-[14px] font-semibold text-[var(--text)]">
                                      {{ user.displayName }}
                                    </p>
                                    @if (!user.active) {
                                      <z-badge variant="secondary">Inaktiv</z-badge>
                                    }
                                  </div>
                                  <p class="truncate text-[12px] text-[var(--text-muted)]">
                                    {{ user.email ?? user.username }}
                                  </p>
                                </div>
                              </div>
                            </td>
                            <td z-table-cell class="min-w-[260px]">
                              <div class="flex flex-wrap gap-1.5">
                                @for (role of assignableRoles; track role) {
                                  <button
                                    type="button"
                                    [attr.data-testid]="'role-toggle-' + user.id + '-' + role"
                                    [disabled]="busyUserId() === user.id"
                                    (click)="toggleRole(user, role)"
                                    class="min-h-[36px] rounded-full px-3 py-1.5 text-[12px] font-medium transition-colors cursor-pointer disabled:opacity-50"
                                    [class]="
                                      user.roles.includes(role)
                                        ? 'bg-[var(--accent)] text-[var(--accent-foreground)] shadow-xs'
                                        : 'bg-[var(--surface-muted)] text-[var(--text-muted)] hover:text-[var(--text)] border border-[var(--border)]'
                                    "
                                  >
                                    {{ roleLabel(role) }}
                                  </button>
                                }
                              </div>
                            </td>
                            <td z-table-cell class="text-right">
                              <div class="inline-flex items-center justify-end">
                                <z-switch
                                  [checked]="user.active"
                                  [disabled]="busyUserId() === user.id"
                                  [ariaLabel]="user.displayName + ' aktiv'"
                                  (checkedChange)="toggleUserActive(user, $event)"
                                />
                              </div>
                            </td>
                          </tr>
                        }
                      </tbody>
                    </table>
                  </div>
                </z-card>

                <z-pagination
                  data-testid="users-pagination"
                  [totalItems]="filteredMembers().length"
                  [pageSize]="usersPageSize"
                  [(page)]="usersPage"
                  itemLabel="Mitglieder"
                />
              }
            }
          </section>
        </div>
      }

      <!-- TAB 2: GETRÄNKE -->
      @if (activeTab() === 'catalog') {
        <div class="space-y-5">
          <!-- Categories -->
          <z-card [padded]="false">
            <div z-card-header class="flex-row items-center justify-between space-y-0">
              <div class="space-y-1">
                <h2 z-card-title>Kategorien</h2>
                <p z-card-description>Farbzuordnung für die Getränkeübersicht</p>
              </div>
              @if (editingCategoryId() !== null) {
                <button z-button variant="ghost" size="sm" type="button" (click)="resetCategoryForm()">
                  Abbrechen
                </button>
              }
            </div>

            <div z-card-content class="space-y-4">
              <div class="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto]">
                <input
                  z-input
                  type="text"
                  maxlength="40"
                  data-testid="category-name-input"
                  placeholder="Kategoriename (z. B. Bier)"
                  [value]="categoryName()"
                  (input)="categoryName.set($any($event.target).value)"
                />
                <button
                  z-button
                  variant="default"
                  type="button"
                  data-testid="category-save-btn"
                  [disabled]="catalogBusy()"
                  (click)="saveCategory()"
                >
                  <lucide-icon [img]="plusIcon" [size]="16" />
                  {{ editingCategoryId() !== null ? 'Aktualisieren' : 'Hinzufügen' }}
                </button>
              </div>

              <div class="space-y-2">
                <span class="block text-[13px] font-medium text-[var(--text)]">Farbe</span>
                <div
                  role="radiogroup"
                  aria-label="Kategoriefarbe"
                  class="flex flex-wrap items-center gap-2.5"
                >
                  @for (swatch of categoryColors; track swatch) {
                    <button
                      type="button"
                      role="radio"
                      [attr.data-testid]="'category-color-' + swatch"
                      [attr.aria-label]="'Farbe ' + swatch"
                      [attr.aria-checked]="isCategoryColorSelected(swatch)"
                      (click)="categoryColor.set(swatch)"
                      class="inline-flex h-9 w-9 items-center justify-center rounded-full transition-transform active:scale-95 cursor-pointer"
                      [style.background-color]="swatch"
                      [class]="
                        isCategoryColorSelected(swatch)
                          ? 'ring-2 ring-[var(--text)] ring-offset-2 ring-offset-[var(--surface)] scale-105'
                          : 'opacity-85 hover:opacity-100'
                      "
                    >
                      @if (isCategoryColorSelected(swatch)) {
                        <lucide-icon
                          [img]="checkIcon"
                          [size]="16"
                          class="text-white"
                          [strokeWidth]="2.75"
                        />
                      }
                    </button>
                  }
                </div>
              </div>

              @if (categoryError()) {
                <z-alert variant="destructive">{{ categoryError() }}</z-alert>
              }

              <div class="flex flex-wrap gap-2">
                @for (cat of categories(); track cat.id) {
                  <div
                    class="inline-flex items-center gap-2 rounded-full border border-[var(--border)] bg-[var(--surface-muted)] py-1 pl-2.5 pr-1.5"
                  >
                    <span
                      class="h-3 w-3 rounded-full"
                      [style.background-color]="safeHexColor(cat.color)"
                    ></span>
                    <span class="text-[13px] font-medium text-[var(--text)]">{{ cat.name }}</span>
                    <button
                      type="button"
                      aria-label="Kategorie bearbeiten"
                      class="rounded-full p-1 text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
                      (click)="startEditCategory(cat)"
                    >
                      <lucide-icon [img]="pencilIcon" [size]="13" />
                    </button>
                    <button
                      type="button"
                      aria-label="Kategorie löschen"
                      class="rounded-full p-1 text-[var(--text-muted)] hover:text-[var(--danger)] cursor-pointer"
                      (click)="deleteCategory(cat)"
                    >
                      <lucide-icon [img]="trashIcon" [size]="13" />
                    </button>
                  </div>
                }
              </div>
            </div>
          </z-card>

          <!-- Drink form -->
          <z-card [padded]="false">
            <div z-card-header class="flex-row items-center justify-between space-y-0">
              <div class="space-y-1">
                <h2 z-card-title>
                  {{ editingDrinkId() !== null ? 'Getränk bearbeiten' : 'Neues Getränk' }}
                </h2>
                <p z-card-description>Name, Preis in Euro und optionale Kategorie</p>
              </div>
              @if (editingDrinkId() !== null) {
                <button z-button variant="ghost" size="sm" type="button" (click)="resetDrinkForm()">
                  Abbrechen
                </button>
              }
            </div>

            <div z-card-content class="space-y-4">
              <div class="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <input
                  z-input
                  type="text"
                  maxlength="60"
                  data-testid="drink-name-input"
                  placeholder="Name (z. B. Pils 0,5l)"
                  [value]="drinkName()"
                  (input)="drinkName.set($any($event.target).value)"
                />
                <input
                  z-input
                  type="text"
                  inputmode="decimal"
                  data-testid="drink-price-input"
                  placeholder="Preis in € (z. B. 2,50)"
                  [value]="drinkPriceInput()"
                  (input)="drinkPriceInput.set($any($event.target).value)"
                />
                <select
                  z-select
                  [value]="drinkCategoryId() ?? ''"
                  (change)="onDrinkCategoryChange($any($event.target).value)"
                >
                  <option value="">Ohne Kategorie</option>
                  @for (cat of categories(); track cat.id) {
                    <option [value]="cat.id">{{ cat.name }}</option>
                  }
                </select>
              </div>

              @if (drinkError()) {
                <z-alert variant="destructive">{{ drinkError() }}</z-alert>
              }
            </div>

            <div z-card-footer class="justify-end">
              <button
                z-button
                variant="default"
                type="button"
                data-testid="drink-save-btn"
                [disabled]="catalogBusy()"
                (click)="saveDrink()"
              >
                {{ editingDrinkId() !== null ? 'Änderungen speichern' : 'Getränk anlegen' }}
              </button>
            </div>
          </z-card>

          <!-- Drink list -->
          @if (drinks().length === 0) {
            <z-empty
              title="Noch keine Getränke"
              description="Lege oben das erste Getränk für den Katalog an."
            />
          } @else {
            <div class="space-y-2">
              <z-card [padded]="false" class="overflow-hidden">
                <div class="overflow-x-auto">
                  <table z-table data-testid="drinks-table">
                    <thead z-table-header>
                      <tr z-table-row class="hover:bg-transparent">
                        <th z-table-head>Getränk</th>
                        <th z-table-head>Kategorie</th>
                        <th z-table-head class="text-right">Preis</th>
                        <th z-table-head class="text-right">Aktiv</th>
                        <th z-table-head class="text-right">Aktionen</th>
                      </tr>
                    </thead>
                    <tbody z-table-body>
                      @for (drink of paginatedDrinks(); track drink.id) {
                        <tr z-table-row>
                          <td z-table-cell class="min-w-[160px]">
                            <div class="flex items-center gap-2.5">
                              <span
                                [attr.data-testid]="'drink-category-dot-' + drink.id"
                                aria-hidden="true"
                                class="h-2.5 w-2.5 shrink-0 rounded-full"
                                [style.background-color]="categoryColorById(drink.categoryId)"
                              ></span>
                              <span
                                class="truncate text-[14px] font-semibold"
                                [class.text-[var(--text)]]="drink.active"
                                [class.text-[var(--text-muted)]]="!drink.active"
                                [class.line-through]="!drink.active"
                              >
                                {{ drink.name }}
                              </span>
                              @if (!drink.active) {
                                <z-badge variant="secondary">Archiviert</z-badge>
                              }
                            </div>
                          </td>
                          <td z-table-cell class="whitespace-nowrap text-[13px] text-[var(--text-muted)]">
                            {{ categoryNameById(drink.categoryId) }}
                          </td>
                          <td
                            z-table-cell
                            class="whitespace-nowrap text-right font-semibold text-[var(--text)] tabular-nums"
                          >
                            {{ formatEur(drink.priceCents) }}
                          </td>
                          <td z-table-cell class="text-right">
                            <div class="inline-flex items-center justify-end">
                              <z-switch
                                [checked]="drink.active"
                                [disabled]="catalogBusy()"
                                [ariaLabel]="drink.name + ' aktiv'"
                                (checkedChange)="toggleDrinkActive(drink, $event)"
                              />
                            </div>
                          </td>
                          <td z-table-cell class="text-right">
                            <div class="inline-flex items-center justify-end gap-1">
                              <button
                                z-button
                                variant="ghost"
                                size="icon"
                                type="button"
                                class="h-9 w-9 min-h-0 min-w-0"
                                aria-label="Getränk bearbeiten"
                                (click)="startEditDrink(drink)"
                              >
                                <lucide-icon [img]="pencilIcon" [size]="15" />
                              </button>
                              <button
                                z-button
                                variant="ghost"
                                size="icon"
                                type="button"
                                class="h-9 w-9 min-h-0 min-w-0 text-[var(--danger)]"
                                aria-label="Getränk entfernen"
                                [disabled]="catalogBusy()"
                                (click)="deleteDrink(drink)"
                              >
                                <lucide-icon [img]="trashIcon" [size]="15" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              </z-card>

              <z-pagination
                data-testid="drinks-pagination"
                [totalItems]="drinks().length"
                [pageSize]="drinksPageSize"
                [(page)]="drinksPage"
                itemLabel="Getränke"
              />
            </div>
          }
        </div>
      }

      <!-- TAB 3: EINSTELLUNGEN -->
      @if (activeTab() === 'settings') {
        <div class="space-y-5">
          <z-card [padded]="false">
            <div z-card-header>
              <h2 z-card-title>Bar &amp; Zahlung</h2>
              <p z-card-description>Rechnungsdaten, E-Mail-Vorlagen und Kiosk-Sicherheit</p>
            </div>

            <div z-card-content class="space-y-4">
              <div class="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div class="space-y-1.5">
                  <label for="s-bar-name" class="block text-[13px] font-medium text-[var(--text)]">
                    Bar-Name
                  </label>
                  <input
                    id="s-bar-name"
                    z-input
                    type="text"
                    maxlength="60"
                    [value]="barName()"
                    (input)="barName.set($any($event.target).value)"
                  />
                </div>

                <div class="space-y-1.5">
                  <label for="s-due-days" class="block text-[13px] font-medium text-[var(--text)]">
                    Zahlungsziel (Tage, 1–90)
                  </label>
                  <input
                    id="s-due-days"
                    z-input
                    type="number"
                    min="1"
                    max="90"
                    [value]="invoiceDueDays()"
                    (input)="invoiceDueDays.set($any($event.target).value)"
                  />
                </div>

                <div class="space-y-1.5 sm:col-span-2">
                  <label for="s-paypal" class="block text-[13px] font-medium text-[var(--text)]">
                    PayPal.me Vorlage
                  </label>
                  <input
                    id="s-paypal"
                    z-input
                    type="url"
                    maxlength="200"
                    placeholder="https://paypal.me/deinname"
                    [value]="paypalMeTemplate()"
                    (input)="paypalMeTemplate.set($any($event.target).value)"
                  />
                </div>

                <div class="space-y-1.5">
                  <label for="s-iban" class="block text-[13px] font-medium text-[var(--text)]">
                    IBAN
                  </label>
                  <input
                    id="s-iban"
                    z-input
                    type="text"
                    maxlength="64"
                    [value]="iban()"
                    (input)="iban.set($any($event.target).value)"
                  />
                </div>

                <div class="space-y-1.5">
                  <label for="s-holder" class="block text-[13px] font-medium text-[var(--text)]">
                    Kontoinhaber
                  </label>
                  <input
                    id="s-holder"
                    z-input
                    type="text"
                    maxlength="120"
                    [value]="accountHolder()"
                    (input)="accountHolder.set($any($event.target).value)"
                  />
                </div>
              </div>

              <z-separator />

              <h3 class="text-[15px] font-semibold text-[var(--text)]">E-Mail-Texte</h3>
              <div class="grid grid-cols-1 gap-4">
                <div class="space-y-1.5">
                  <label for="s-from" class="block text-[13px] font-medium text-[var(--text)]">
                    Absendername
                  </label>
                  <input
                    id="s-from"
                    z-input
                    type="text"
                    maxlength="80"
                    [value]="emailFromName()"
                    (input)="emailFromName.set($any($event.target).value)"
                  />
                </div>
                <div class="space-y-1.5">
                  <label for="s-intro" class="block text-[13px] font-medium text-[var(--text)]">
                    Einleitungstext
                  </label>
                  <textarea
                    id="s-intro"
                    z-input
                    rows="3"
                    maxlength="1000"
                    [value]="emailIntro()"
                    (input)="emailIntro.set($any($event.target).value)"
                  ></textarea>
                </div>
              </div>

              <z-separator />

              <div class="space-y-3">
                <div class="flex items-center justify-between">
                  <div class="flex items-center gap-2">
                    <lucide-icon [img]="keyIcon" [size]="16" class="text-[var(--text-muted)]" />
                    <h3 class="text-[15px] font-semibold text-[var(--text)]">Kiosk Exit-PIN</h3>
                  </div>
                  <z-badge [variant]="kioskPinConfigured() ? 'success' : 'secondary'">
                    {{ kioskPinConfigured() ? 'Gesetzt' : 'Nicht gesetzt' }}
                  </z-badge>
                </div>

                <div class="flex flex-col gap-3 sm:flex-row sm:items-center">
                  <input
                    z-input
                    type="password"
                    inputmode="numeric"
                    autocomplete="new-password"
                    maxlength="8"
                    data-testid="settings-pin-input"
                    placeholder="Neue PIN (4–8 Ziffern)"
                    [value]="newKioskPin()"
                    (input)="onPinInput($any($event.target).value)"
                  />
                  @if (kioskPinConfigured()) {
                    <button z-button variant="outline" type="button" (click)="toggleClearPin()">
                      {{ clearKioskPin() ? 'Löschen abbrechen' : 'PIN entfernen' }}
                    </button>
                  }
                </div>
                @if (clearKioskPin()) {
                  <z-alert variant="warning">
                    Die gespeicherte Kiosk-PIN wird beim Speichern entfernt.
                  </z-alert>
                }
              </div>

              @if (settingsError()) {
                <z-alert variant="destructive">{{ settingsError() }}</z-alert>
              }
            </div>

            <div z-card-footer class="justify-end">
              <button
                z-button
                variant="default"
                type="button"
                data-testid="settings-save-btn"
                [disabled]="savingSettings()"
                (click)="saveSettings()"
              >
                {{ savingSettings() ? 'Speichere…' : 'Einstellungen speichern' }}
              </button>
            </div>
          </z-card>

          <!-- Heating Defaults -->
          <z-card [padded]="false">
            <div z-card-header>
              <div class="flex items-center gap-2">
                <lucide-icon [img]="flameIcon" [size]="18" class="text-[var(--warning)]" />
                <h2 z-card-title>Heizung Standardwerte</h2>
              </div>
              <p z-card-description>Voreinstellungen für Automatikbetrieb und Abschaltung</p>
            </div>

            <div z-card-content class="space-y-4">
              <div class="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div class="space-y-1.5">
                  <label for="h-target" class="block text-[13px] font-medium text-[var(--text)]">
                    Zieltemperatur (°C)
                  </label>
                  <input
                    id="h-target"
                    z-input
                    type="number"
                    step="0.5"
                    [min]="heatingBounds.minTargetC"
                    [max]="heatingBounds.maxTargetC"
                    [value]="heatingTarget()"
                    (input)="heatingTarget.set($any($event.target).value)"
                  />
                </div>

                <div class="space-y-1.5">
                  <label for="h-hyst" class="block text-[13px] font-medium text-[var(--text)]">
                    Hysterese (°C)
                  </label>
                  <input
                    id="h-hyst"
                    z-input
                    type="number"
                    step="0.1"
                    [min]="heatingBounds.minHysteresisC"
                    [max]="heatingBounds.maxHysteresisC"
                    [value]="heatingHysteresis()"
                    (input)="heatingHysteresis.set($any($event.target).value)"
                  />
                </div>

                <div class="space-y-1.5">
                  <label for="h-shut" class="block text-[13px] font-medium text-[var(--text)]">
                    Abschaltzeit (HH:mm)
                  </label>
                  <input
                    id="h-shut"
                    z-input
                    type="time"
                    [value]="heatingShutdown()"
                    (input)="heatingShutdown.set($any($event.target).value)"
                  />
                </div>
              </div>

              @if (heatingError()) {
                <z-alert variant="destructive">{{ heatingError() }}</z-alert>
              }
            </div>

            <div z-card-footer class="justify-end">
              <button
                z-button
                variant="secondary"
                type="button"
                [disabled]="savingHeating()"
                (click)="saveHeating()"
              >
                {{ savingHeating() ? 'Speichere…' : 'Heizung speichern' }}
              </button>
            </div>
          </z-card>
        </div>
      }

      <!-- TAB 4: PROTOKOLL -->
      @if (activeTab() === 'audit') {
        <div class="space-y-5">
          <div
            data-testid="audit-filter-strip"
            class="flex flex-nowrap gap-2 overflow-x-auto scrollbar-none pb-0.5"
          >
            @for (cat of activityFilters; track cat) {
              <button
                type="button"
                (click)="selectActivityFilter(cat)"
                class="shrink-0 min-h-[34px] rounded-full px-3.5 py-1 text-[13px] font-medium transition-colors cursor-pointer"
                [class]="
                  activityFilter() === cat
                    ? 'bg-[var(--accent)] text-[var(--accent-foreground)] shadow-xs'
                    : 'bg-[var(--surface)] border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--text)]'
                "
              >
                {{ activityLabel(cat) }}
              </button>
            }
          </div>

          @if (filteredActivity().length === 0) {
            <z-empty
              title="Keine Protokolleinträge"
              description="Für den gewählten Filter liegen aktuell keine Ereignisse vor."
            />
          } @else {
            <div class="space-y-2">
              <z-card [padded]="false" class="overflow-hidden">
                <div class="overflow-x-auto">
                  <table z-table data-testid="activity-table">
                    <thead z-table-header>
                      <tr z-table-row class="hover:bg-transparent">
                        <th z-table-head>Kategorie</th>
                        <th z-table-head>Ereignis</th>
                        <th z-table-head>Quelle</th>
                        <th z-table-head class="text-right">Zeitpunkt</th>
                      </tr>
                    </thead>
                    <tbody z-table-body>
                      @for (entry of paginatedActivity(); track entry.id) {
                        <tr z-table-row>
                          <td z-table-cell class="whitespace-nowrap">
                            <z-badge [variant]="categoryBadgeVariant(entry.category)">
                              {{ entry.category }}
                            </z-badge>
                          </td>
                          <td z-table-cell class="min-w-[220px]">
                            <p class="text-[14px] font-medium text-[var(--text)]">
                              {{ entry.summary }}
                            </p>
                            @if (entry.actorDisplayName || entry.targetDisplayName) {
                              <p class="mt-0.5 text-[12px] text-[var(--text-muted)]">
                                @if (entry.actorDisplayName) {
                                  Von: {{ entry.actorDisplayName }}
                                }
                                @if (entry.actorDisplayName && entry.targetDisplayName) {
                                  ·
                                }
                                @if (entry.targetDisplayName) {
                                  Für: {{ entry.targetDisplayName }}
                                }
                              </p>
                            }
                          </td>
                          <td z-table-cell class="whitespace-nowrap">
                            <z-badge variant="outline">{{ sourceLabel(entry.source) }}</z-badge>
                          </td>
                          <td
                            z-table-cell
                            class="whitespace-nowrap text-right text-[12px] text-[var(--text-muted)] tabular-nums"
                          >
                            {{ formatDateTime(entry.createdAt) }}
                          </td>
                        </tr>
                      }
                    </tbody>
                  </table>
                </div>
              </z-card>

              <z-pagination
                data-testid="activity-pagination"
                [totalItems]="filteredActivity().length"
                [pageSize]="activityPageSize"
                [(page)]="activityPage"
                itemLabel="Einträge"
              />
            </div>
          }
        </div>
      }
    </section>
  `,
})
export class AdminComponent implements OnInit {
  private readonly billing = inject(BillingService);
  private readonly userService = inject(UserService);
  private readonly toast = inject(ToastService);
  private readonly logger = inject(LoggerService);

  protected readonly refreshIcon = RefreshCw;
  protected readonly searchIcon = Search;
  protected readonly clearIcon = X;
  protected readonly checkIcon = Check;
  protected readonly userCheckIcon = UserCheck;
  protected readonly plusIcon = Plus;
  protected readonly pencilIcon = Pencil;
  protected readonly trashIcon = Trash2;
  protected readonly keyIcon = KeyRound;
  protected readonly flameIcon = Flame;

  protected readonly heatingBounds = HEATING_BOUNDS;
  protected readonly categoryColors = CATEGORY_COLORS;
  protected readonly assignableRoles = ASSIGNABLE_ROLES;
  protected readonly extraApprovalRoles = EXTRA_APPROVAL_ROLES;
  protected readonly activityFilters: readonly ActivityFilter[] = ['ALL', ...ACTIVITY_CATEGORIES];

  protected readonly usersPageSize = USERS_PAGE_SIZE;
  protected readonly drinksPageSize = DRINKS_PAGE_SIZE;
  protected readonly activityPageSize = ACTIVITY_PAGE_SIZE;

  protected readonly tabs: ZTabItem[] = [
    { value: 'users', label: 'Nutzer' },
    { value: 'catalog', label: 'Getränke' },
    { value: 'settings', label: 'Einstellungen' },
    { value: 'audit', label: 'Protokoll' },
  ];

  protected readonly activeTab = signal('users');
  protected readonly loading = signal(false);
  protected readonly errorMessage = signal<string | null>(null);

  // Users
  protected readonly users = signal<UserDto[]>([]);
  protected readonly busyUserId = signal<number | null>(null);
  protected readonly approvalExtraRoles = signal<Record<number, AppRole[]>>({});
  protected readonly usersPage = signal(1);

  protected readonly pendingUsers = computed(() =>
    this.users().filter(
      (u) => u.roles.includes('pending') && !u.roles.some((r) => ASSIGNABLE_ROLES.includes(r)),
    ),
  );
  protected readonly activeMembers = computed(() =>
    this.users().filter((u) => !this.pendingUsers().some((p) => p.id === u.id)),
  );
  protected readonly memberSearch = signal('');
  protected readonly filteredMembers = computed(() => {
    const query = this.memberSearch().trim().toLowerCase();
    if (!query) {
      return this.activeMembers();
    }
    return this.activeMembers().filter(
      (u) =>
        u.displayName.toLowerCase().includes(query) ||
        u.username.toLowerCase().includes(query) ||
        (u.email?.toLowerCase().includes(query) ?? false),
    );
  });
  protected readonly paginatedMembers = computed(() => {
    const list = this.filteredMembers();
    const totalPages = Math.max(1, Math.ceil(list.length / USERS_PAGE_SIZE));
    const safePage = Math.min(Math.max(1, this.usersPage()), totalPages);
    const start = (safePage - 1) * USERS_PAGE_SIZE;
    return list.slice(start, start + USERS_PAGE_SIZE);
  });

  // Catalog
  protected readonly categories = signal<CategoryDto[]>([]);
  protected readonly drinks = signal<DrinkDto[]>([]);
  protected readonly catalogBusy = signal(false);
  protected readonly drinksPage = signal(1);

  protected readonly paginatedDrinks = computed(() => {
    const list = this.drinks();
    const totalPages = Math.max(1, Math.ceil(list.length / DRINKS_PAGE_SIZE));
    const safePage = Math.min(Math.max(1, this.drinksPage()), totalPages);
    const start = (safePage - 1) * DRINKS_PAGE_SIZE;
    return list.slice(start, start + DRINKS_PAGE_SIZE);
  });

  protected readonly editingCategoryId = signal<number | null>(null);
  protected readonly categoryName = signal('');
  protected readonly categoryColor = signal('#007AFF');
  protected readonly categoryError = signal<string | null>(null);

  protected readonly editingDrinkId = signal<number | null>(null);
  protected readonly drinkName = signal('');
  protected readonly drinkPriceInput = signal('');
  protected readonly drinkCategoryId = signal<number | null>(null);
  protected readonly drinkError = signal<string | null>(null);

  // Settings
  protected readonly barName = signal('');
  protected readonly paypalMeTemplate = signal('');
  protected readonly iban = signal('');
  protected readonly accountHolder = signal('');
  protected readonly invoiceDueDays = signal('14');
  protected readonly emailFromName = signal('');
  protected readonly emailIntro = signal('');
  protected readonly kioskPinConfigured = signal(false);
  protected readonly newKioskPin = signal('');
  protected readonly clearKioskPin = signal(false);
  protected readonly settingsError = signal<string | null>(null);
  protected readonly savingSettings = signal(false);

  // Heating
  protected readonly heatingTarget = signal('20');
  protected readonly heatingHysteresis = signal('0.5');
  protected readonly heatingShutdown = signal('02:00');
  protected readonly heatingError = signal<string | null>(null);
  protected readonly savingHeating = signal(false);

  // Audit
  protected readonly activity = signal<ActivityLogDto[]>([]);
  protected readonly activityFilter = signal<ActivityFilter>('ALL');
  protected readonly activityPage = signal(1);

  protected readonly filteredActivity = computed(() => {
    const filter = this.activityFilter();
    if (filter === 'ALL') {
      return this.activity();
    }
    return this.activity().filter((entry) => entry.category === filter);
  });

  protected readonly paginatedActivity = computed(() => {
    const list = this.filteredActivity();
    const totalPages = Math.max(1, Math.ceil(list.length / ACTIVITY_PAGE_SIZE));
    const safePage = Math.min(Math.max(1, this.activityPage()), totalPages);
    const start = (safePage - 1) * ACTIVITY_PAGE_SIZE;
    return list.slice(start, start + ACTIVITY_PAGE_SIZE);
  });

  protected readonly formatEur = formatEur;
  protected readonly formatDateTime = formatDateTime;

  ngOnInit(): void {
    void this.loadAll();
  }

  async loadAll(): Promise<void> {
    this.loading.set(true);
    this.errorMessage.set(null);
    try {
      const [users, catalog, settings, heating, activity] = await Promise.all([
        firstValueFrom(this.userService.listUsers()),
        firstValueFrom(this.billing.getCatalog(true)),
        firstValueFrom(this.billing.getSettings()),
        firstValueFrom(this.billing.getHeating()),
        firstValueFrom(this.billing.listActivity({ limit: 100 })),
      ]);
      this.users.set(users);
      this.categories.set(catalog.categories);
      this.drinks.set(catalog.drinks);
      this.applySettings(settings);
      this.applyHeating(heating);
      this.activity.set(activity);
    } catch (err) {
      this.logger.warn('admin', 'load_failed', { err });
      this.errorMessage.set(
        extractHttpErrorMessage(err, 'Admin-Daten konnten nicht geladen werden.'),
      );
    } finally {
      this.loading.set(false);
    }
  }

  // --- Users ---
  protected onMemberSearchChange(value: string): void {
    this.memberSearch.set(value);
    this.usersPage.set(1);
  }

  protected clearMemberSearch(): void {
    this.memberSearch.set('');
    this.usersPage.set(1);
  }

  protected roleLabel(role: AppRole): string {
    return ROLE_LABELS[role];
  }

  protected isApprovalRoleSelected(userId: number, role: AppRole): boolean {
    return (this.approvalExtraRoles()[userId] ?? []).includes(role);
  }

  protected toggleApprovalExtraRole(userId: number, role: AppRole): void {
    this.approvalExtraRoles.update((map) => {
      const current = map[userId] ?? [];
      const next = current.includes(role) ? current.filter((r) => r !== role) : [...current, role];
      return { ...map, [userId]: next };
    });
  }

  async approveUser(user: UserDto): Promise<void> {
    this.busyUserId.set(user.id);
    const extra = this.approvalExtraRoles()[user.id] ?? [];
    try {
      const updated = await firstValueFrom(this.userService.approveUser(user.id, extra));
      this.users.update((list) => list.map((u) => (u.id === updated.id ? updated : u)));
      this.toast.success(`${user.displayName} wurde freigegeben.`);
    } catch (err) {
      this.logger.warn('admin', 'approve_user_failed', { userId: user.id, err });
      this.toast.error(extractHttpErrorMessage(err, 'Freigabe fehlgeschlagen.'));
    } finally {
      this.busyUserId.set(null);
    }
  }

  async toggleRole(user: UserDto, role: AppRole): Promise<void> {
    const hasRole = user.roles.includes(role);
    const nextRoles = hasRole
      ? user.roles.filter((r) => r !== role)
      : [...user.roles.filter((r) => r !== 'pending'), role];

    this.busyUserId.set(user.id);
    try {
      const updated = await firstValueFrom(this.userService.updateRoles(user.id, nextRoles));
      this.users.update((list) => list.map((u) => (u.id === updated.id ? updated : u)));
      this.toast.success(`Rollen für ${user.displayName} aktualisiert.`);
    } catch (err) {
      this.logger.warn('admin', 'update_roles_failed', { userId: user.id, err });
      this.toast.error(extractHttpErrorMessage(err, 'Rollen konnten nicht geändert werden.'));
    } finally {
      this.busyUserId.set(null);
    }
  }

  async toggleUserActive(user: UserDto, active: boolean): Promise<void> {
    if (user.active === active) {
      return;
    }
    this.busyUserId.set(user.id);
    try {
      const updated = await firstValueFrom(this.userService.updateUser(user.id, { active }));
      this.users.update((list) => list.map((u) => (u.id === updated.id ? updated : u)));
      this.toast.info(`${user.displayName} ${active ? 'aktiviert' : 'deaktiviert'}.`);
    } catch (err) {
      this.logger.warn('admin', 'toggle_active_failed', { userId: user.id, err });
      this.toast.error(extractHttpErrorMessage(err, 'Status konnte nicht geändert werden.'));
    } finally {
      this.busyUserId.set(null);
    }
  }

  // --- Catalog ---
  protected safeHexColor(color: string): string {
    return isValidHexColor(color) ? color : '#007AFF';
  }

  protected isCategoryColorSelected(swatch: string): boolean {
    return this.categoryColor().trim().toUpperCase() === swatch.toUpperCase();
  }

  protected categoryColorById(categoryId: number | null): string {
    if (categoryId === null) {
      return '#8E8E93';
    }
    const found = this.categories().find((c) => c.id === categoryId);
    return found ? this.safeHexColor(found.color) : '#8E8E93';
  }

  protected categoryNameById(categoryId: number | null): string {
    if (categoryId === null) {
      return 'Ohne Kategorie';
    }
    return this.categories().find((c) => c.id === categoryId)?.name ?? 'Ohne Kategorie';
  }

  protected startEditCategory(cat: CategoryDto): void {
    this.editingCategoryId.set(cat.id);
    this.categoryName.set(cat.name);
    this.categoryColor.set(this.safeHexColor(cat.color));
    this.categoryError.set(null);
  }

  protected resetCategoryForm(): void {
    this.editingCategoryId.set(null);
    this.categoryName.set('');
    this.categoryColor.set('#007AFF');
    this.categoryError.set(null);
  }

  async saveCategory(): Promise<void> {
    this.categoryError.set(null);
    const name = this.categoryName().trim();
    const color = this.categoryColor().trim();
    if (!name || name.length > 40) {
      this.categoryError.set('Kategoriename muss zwischen 1 und 40 Zeichen lang sein.');
      return;
    }
    if (!isValidHexColor(color)) {
      this.categoryError.set('Farbe muss ein 6-stelliger Hex-Code sein (z. B. #007AFF).');
      return;
    }

    this.catalogBusy.set(true);
    try {
      const id = this.editingCategoryId();
      if (id !== null) {
        const updated = await firstValueFrom(this.billing.updateCategory(id, { name, color }));
        this.categories.update((list) => list.map((c) => (c.id === updated.id ? updated : c)));
        this.toast.success('Kategorie aktualisiert.');
      } else {
        const created = await firstValueFrom(
          this.billing.createCategory({ name, color, sortOrder: this.categories().length }),
        );
        this.categories.update((list) => [...list, created]);
        this.toast.success('Kategorie angelegt.');
      }
      this.resetCategoryForm();
    } catch (err) {
      this.logger.warn('admin', 'save_category_failed', { err });
      this.toast.error(extractHttpErrorMessage(err, 'Kategorie konnte nicht gespeichert werden.'));
    } finally {
      this.catalogBusy.set(false);
    }
  }

  async deleteCategory(cat: CategoryDto): Promise<void> {
    this.catalogBusy.set(true);
    try {
      await firstValueFrom(this.billing.deleteCategory(cat.id));
      this.categories.update((list) => list.filter((c) => c.id !== cat.id));
      this.toast.info(`Kategorie „${cat.name}“ gelöscht.`);
    } catch (err) {
      this.logger.warn('admin', 'delete_category_failed', { categoryId: cat.id, err });
      this.toast.error(extractHttpErrorMessage(err, 'Kategorie konnte nicht gelöscht werden.'));
    } finally {
      this.catalogBusy.set(false);
    }
  }

  protected onDrinkCategoryChange(raw: string): void {
    if (!raw) {
      this.drinkCategoryId.set(null);
      return;
    }
    const parsed = Number.parseInt(raw, 10);
    this.drinkCategoryId.set(Number.isInteger(parsed) && parsed > 0 ? parsed : null);
  }

  protected startEditDrink(drink: DrinkDto): void {
    this.editingDrinkId.set(drink.id);
    this.drinkName.set(drink.name);
    this.drinkPriceInput.set(centsToInputString(drink.priceCents));
    this.drinkCategoryId.set(drink.categoryId);
    this.drinkError.set(null);
  }

  protected resetDrinkForm(): void {
    this.editingDrinkId.set(null);
    this.drinkName.set('');
    this.drinkPriceInput.set('');
    this.drinkCategoryId.set(null);
    this.drinkError.set(null);
  }

  async saveDrink(): Promise<void> {
    this.drinkError.set(null);
    const name = this.drinkName().trim();
    if (!name || name.length > 60) {
      this.drinkError.set('Getränkename muss zwischen 1 und 60 Zeichen lang sein.');
      return;
    }
    const priceCents = parseEurToCents(this.drinkPriceInput(), 1000);
    if (priceCents === null) {
      this.drinkError.set('Bitte einen gültigen Preis zwischen 0,01 € und 1.000,00 € eingeben.');
      return;
    }

    const id = this.editingDrinkId();
    const existing = id !== null ? this.drinks().find((d) => d.id === id) : undefined;

    this.catalogBusy.set(true);
    try {
      const payload = {
        categoryId: this.drinkCategoryId(),
        name,
        priceCents,
        icon: null,
        active: existing?.active ?? true,
        sortOrder: existing?.sortOrder ?? this.drinks().length,
      };
      if (id !== null) {
        const updated = await firstValueFrom(this.billing.updateDrink(id, payload));
        this.drinks.update((list) => list.map((d) => (d.id === updated.id ? updated : d)));
        this.toast.success('Getränk aktualisiert.');
      } else {
        const created = await firstValueFrom(this.billing.createDrink(payload));
        this.drinks.update((list) => [...list, created]);
        this.toast.success('Getränk angelegt.');
      }
      this.resetDrinkForm();
    } catch (err) {
      this.logger.warn('admin', 'save_drink_failed', { err });
      this.toast.error(extractHttpErrorMessage(err, 'Getränk konnte nicht gespeichert werden.'));
    } finally {
      this.catalogBusy.set(false);
    }
  }

  async toggleDrinkActive(drink: DrinkDto, active: boolean): Promise<void> {
    if (drink.active === active) {
      return;
    }
    this.catalogBusy.set(true);
    try {
      const updated = await firstValueFrom(
        this.billing.updateDrink(drink.id, {
          categoryId: drink.categoryId,
          name: drink.name,
          priceCents: drink.priceCents,
          icon: null,
          active,
          sortOrder: drink.sortOrder,
        }),
      );
      this.drinks.update((list) => list.map((d) => (d.id === updated.id ? updated : d)));
      this.toast.info(`${drink.name} ${active ? 'aktiviert' : 'archiviert'}.`);
    } catch (err) {
      this.logger.warn('admin', 'toggle_drink_failed', { drinkId: drink.id, err });
      this.toast.error(extractHttpErrorMessage(err, 'Getränk konnte nicht geändert werden.'));
    } finally {
      this.catalogBusy.set(false);
    }
  }

  async deleteDrink(drink: DrinkDto): Promise<void> {
    this.catalogBusy.set(true);
    try {
      const res = await firstValueFrom(this.billing.deleteDrink(drink.id));
      if (res.deleted) {
        this.drinks.update((list) => list.filter((d) => d.id !== drink.id));
        this.toast.info(`„${drink.name}“ gelöscht.`);
      } else if (res.deactivated && res.drink) {
        const updated = res.drink;
        this.drinks.update((list) => list.map((d) => (d.id === updated.id ? updated : d)));
        this.toast.info(`„${drink.name}“ wurde archiviert (bereits verwendet).`);
      }
    } catch (err) {
      this.logger.warn('admin', 'delete_drink_failed', { drinkId: drink.id, err });
      this.toast.error(extractHttpErrorMessage(err, 'Getränk konnte nicht gelöscht werden.'));
    } finally {
      this.catalogBusy.set(false);
    }
  }

  // --- Settings ---
  protected onPinInput(value: string): void {
    this.newKioskPin.set(value);
    if (value.length > 0) {
      this.clearKioskPin.set(false);
    }
    this.settingsError.set(null);
  }

  protected toggleClearPin(): void {
    const next = !this.clearKioskPin();
    this.clearKioskPin.set(next);
    if (next) {
      this.newKioskPin.set('');
    }
    this.settingsError.set(null);
  }

  async saveSettings(): Promise<void> {
    this.settingsError.set(null);
    const barName = this.barName().trim();
    if (!barName || barName.length > 60) {
      this.settingsError.set('Bar-Name muss zwischen 1 und 60 Zeichen lang sein.');
      return;
    }

    const dueDays = Number.parseInt(this.invoiceDueDays(), 10);
    if (!Number.isInteger(dueDays) || dueDays < 1 || dueDays > 90) {
      this.settingsError.set('Zahlungsziel muss zwischen 1 und 90 Tagen liegen.');
      return;
    }

    const paypalMeTemplate = this.paypalMeTemplate().trim();
    if (paypalMeTemplate && !isSafePaypalUrl(paypalMeTemplate)) {
      this.settingsError.set(
        'PayPal.me Vorlage muss mit https://paypal.me/ oder https://www.paypal.me/ beginnen.',
      );
      return;
    }

    const pin = this.newKioskPin();
    if (pin.length > 0 && !isValidKioskPin(pin)) {
      this.settingsError.set('Kiosk-PIN muss aus 4–8 Ziffern bestehen.');
      return;
    }

    this.savingSettings.set(true);
    try {
      const updated = await firstValueFrom(
        this.billing.updateSettings({
          barName,
          paypalMeTemplate,
          iban: this.iban().trim(),
          accountHolder: this.accountHolder().trim(),
          invoiceDueDays: dueDays,
          emailFromName: this.emailFromName().trim(),
          emailIntro: this.emailIntro().trim(),
          newKioskPin: pin.length > 0 ? pin : undefined,
          clearKioskPin: this.clearKioskPin() ? true : undefined,
        }),
      );
      this.applySettings(updated);
      this.toast.success('Einstellungen gespeichert.');
    } catch (err) {
      this.logger.warn('admin', 'save_settings_failed', { err });
      this.toast.error(
        extractHttpErrorMessage(err, 'Einstellungen konnten nicht gespeichert werden.'),
      );
    } finally {
      this.savingSettings.set(false);
    }
  }

  async saveHeating(): Promise<void> {
    this.heatingError.set(null);
    const targetTemperature = Number.parseFloat(this.heatingTarget());
    const hysteresisC = Number.parseFloat(this.heatingHysteresis());
    const shutdownTime = this.heatingShutdown().trim();

    if (
      !Number.isFinite(targetTemperature) ||
      targetTemperature < HEATING_BOUNDS.minTargetC ||
      targetTemperature > HEATING_BOUNDS.maxTargetC
    ) {
      this.heatingError.set(
        `Zieltemperatur muss zwischen ${HEATING_BOUNDS.minTargetC} und ${HEATING_BOUNDS.maxTargetC} °C liegen.`,
      );
      return;
    }
    if (
      !Number.isFinite(hysteresisC) ||
      hysteresisC < HEATING_BOUNDS.minHysteresisC ||
      hysteresisC > HEATING_BOUNDS.maxHysteresisC
    ) {
      this.heatingError.set(
        `Hysterese muss zwischen ${HEATING_BOUNDS.minHysteresisC} und ${HEATING_BOUNDS.maxHysteresisC} °C liegen.`,
      );
      return;
    }
    if (!isValidShutdownTime(shutdownTime)) {
      this.heatingError.set('Abschaltzeit muss im Format HH:mm sein.');
      return;
    }

    this.savingHeating.set(true);
    try {
      const updated = await firstValueFrom(
        this.billing.updateHeating({ targetTemperature, hysteresisC, shutdownTime }),
      );
      this.applyHeating(updated);
      this.toast.success('Heizungs-Standardwerte gespeichert.');
    } catch (err) {
      this.logger.warn('admin', 'save_heating_failed', { err });
      this.toast.error(
        extractHttpErrorMessage(err, 'Heizungseinstellungen konnten nicht gespeichert werden.'),
      );
    } finally {
      this.savingHeating.set(false);
    }
  }

  // --- Audit ---
  protected activityLabel(filter: ActivityFilter): string {
    return ACTIVITY_LABELS[filter];
  }

  protected async selectActivityFilter(filter: ActivityFilter): Promise<void> {
    this.activityFilter.set(filter);
    this.activityPage.set(1);
    try {
      const entries = await firstValueFrom(
        this.billing.listActivity({
          limit: 100,
          category: filter === 'ALL' ? undefined : filter,
        }),
      );
      this.activity.set(entries);
    } catch (err) {
      this.logger.warn('admin', 'filter_activity_failed', { filter, err });
    }
  }

  protected sourceLabel(source: string): string {
    switch (source.toUpperCase()) {
      case 'KIOSK':
        return 'Kiosk';
      case 'SYSTEM':
        return 'System';
      default:
        return 'App';
    }
  }

  protected categoryBadgeVariant(category: string): ZBadgeVariants['variant'] {
    switch (category) {
      case 'DRINK':
        return 'default';
      case 'INVOICE':
        return 'warning';
      case 'PAYMENT':
        return 'success';
      case 'HEATING':
        return 'destructive';
      default:
        return 'secondary';
    }
  }

  private applySettings(settings: BarSettingsDto): void {
    this.barName.set(settings.barName);
    this.paypalMeTemplate.set(settings.paypalMeTemplate);
    this.iban.set(settings.iban);
    this.accountHolder.set(settings.accountHolder);
    this.invoiceDueDays.set(String(settings.invoiceDueDays));
    this.emailFromName.set(settings.emailFromName);
    this.emailIntro.set(settings.emailIntro);
    this.kioskPinConfigured.set(settings.kioskPinConfigured);
    this.newKioskPin.set('');
    this.clearKioskPin.set(false);
  }

  private applyHeating(heating: DeviceSnapshotDto): void {
    this.heatingTarget.set(String(heating.targetTemperature));
    this.heatingHysteresis.set(String(heating.hysteresisC));
    this.heatingShutdown.set(heating.shutdownTime ?? '02:00');
  }
}
