import { Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink, RouterLinkActive } from '@angular/router';
import {
  Beer,
  Home,
  LogOut,
  LucideAngularModule,
  Monitor,
  Moon,
  Receipt,
  Shield,
  Sun,
  Tablet,
  Wallet,
} from 'lucide-angular';
import type { AppRole } from '../core/api.models';
import { AuthService } from '../core/auth.service';
import { ThemeService } from '../core/theme.service';
import {
  ZAvatarComponent,
  ZBadgeComponent,
  ZButtonComponent,
  ZDialogComponent,
  ZSeparatorComponent,
} from '../shared/components';
import { cn } from '../shared/utils/cn';

interface NavTab {
  label: string;
  route: string;
  icon: typeof Home;
  roles?: AppRole[];
}

const ALL_TABS: NavTab[] = [
  { label: 'Bar', route: '/dashboard', icon: Home },
  { label: 'Trinken', route: '/drinks', icon: Beer },
  { label: 'Konto', route: '/account', icon: Wallet },
  { label: 'Kasse', route: '/billing', icon: Receipt, roles: ['treasurer', 'admin'] },
  { label: 'Admin', route: '/admin', icon: Shield, roles: ['admin'] },
];

@Component({
  selector: 'app-shell',
  standalone: true,
  imports: [
    RouterLink,
    RouterLinkActive,
    LucideAngularModule,
    ZAvatarComponent,
    ZBadgeComponent,
    ZButtonComponent,
    ZDialogComponent,
    ZSeparatorComponent,
  ],
  template: `
    <div class="min-h-screen flex flex-col bg-[var(--bg)] text-[var(--text)]">
      <header
        class="sticky top-0 z-30 border-b border-[var(--border)] bg-[var(--surface)] safe-top"
      >
        <div class="mx-auto flex h-14 max-w-4xl items-center justify-between gap-3 px-4">
          <a
            routerLink="/dashboard"
            class="flex items-center gap-2 text-[16px] font-semibold tracking-tight text-[var(--text)] no-underline truncate"
          >
            <span>{{ auth.barName() }}</span>
          </a>

          <div class="flex items-center gap-1">
            @if (canOpenKiosk()) {
              <a
                z-button
                variant="ghost"
                size="icon"
                routerLink="/kiosk"
                aria-label="Kiosk-Modus öffnen"
                title="Kiosk-Modus"
              >
                <lucide-icon [img]="tabletIcon" [size]="20" />
              </a>
            }

            <button
              z-button
              variant="ghost"
              size="icon"
              type="button"
              (click)="theme.cycle()"
              [attr.aria-label]="themeAriaLabel()"
              [title]="themeAriaLabel()"
            >
              <lucide-icon [img]="themeIcon()" [size]="20" />
            </button>

            @if (auth.currentUser(); as user) {
              <button
                type="button"
                (click)="profileOpen.set(true)"
                aria-label="Benutzermenü öffnen"
                class="inline-flex h-11 w-11 items-center justify-center rounded-[var(--radius-control)] hover:bg-[var(--surface-muted)] transition-colors cursor-pointer"
              >
                <z-avatar
                  [name]="user.displayName"
                  [color]="user.avatarColor"
                  size="sm"
                />
              </button>
            }
          </div>
        </div>
      </header>

      <main class="mx-auto w-full max-w-4xl flex-1 px-4 pt-5 app-main-padding">
        <ng-content />
      </main>

      <nav
        aria-label="Hauptnavigation"
        class="fixed inset-x-0 bottom-0 z-30 border-t border-[var(--border)] bg-[var(--surface)] safe-bottom"
      >
        <div class="mx-auto flex h-16 max-w-lg items-center justify-around px-2">
          @for (tab of visibleTabs(); track tab.route) {
            <a
              [routerLink]="tab.route"
              routerLinkActive
              #rla="routerLinkActive"
              [class]="navTabClass(rla.isActive)"
            >
              <lucide-icon [img]="tab.icon" [size]="20" [strokeWidth]="rla.isActive ? 2.25 : 1.75" />
              <span>{{ tab.label }}</span>
            </a>
          }
        </div>
      </nav>

      <z-dialog [(open)]="profileOpen" title="Konto">
        @if (auth.currentUser(); as user) {
          <div class="flex items-center gap-3 pb-4">
            <z-avatar [name]="user.displayName" [color]="user.avatarColor" size="lg" />
            <div class="min-w-0 flex-1">
              <p class="truncate text-[16px] font-semibold text-[var(--text)]">
                {{ user.displayName }}
              </p>
              @if (user.email) {
                <p class="truncate text-[13px] text-[var(--text-muted)]">{{ user.email }}</p>
              }
              <div class="mt-2 flex flex-wrap gap-1.5">
                @for (role of user.roles; track role) {
                  <z-badge variant="secondary">{{ role }}</z-badge>
                }
              </div>
            </div>
          </div>

          @if (auth.isDevMode() && auth.devUsers().length > 0) {
            <z-separator class="my-3" />
            <p class="mb-2 text-[12px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              Dev-Benutzer wechseln
            </p>
            <div class="max-h-52 space-y-1.5 overflow-y-auto pr-1">
              @for (devUser of auth.devUsers(); track devUser.id) {
                <button
                  type="button"
                  (click)="onSwitchDevUser(devUser.id)"
                  class="flex w-full min-h-[44px] items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left transition-colors cursor-pointer"
                  [class]="
                    devUser.id === auth.devUserId()
                      ? 'border-[var(--text)] bg-[var(--surface-muted)]'
                      : 'border-[var(--border)] bg-[var(--surface)] hover:bg-[var(--surface-muted)]'
                  "
                >
                  <div class="flex items-center gap-2.5 min-w-0">
                    <z-avatar
                      [name]="devUser.displayName"
                      [color]="devUser.avatarColor"
                      size="sm"
                    />
                    <span class="truncate text-[14px] font-medium text-[var(--text)]">
                      {{ devUser.displayName }}
                    </span>
                  </div>
                  <div class="flex shrink-0 gap-1">
                    @for (role of devUser.roles; track role) {
                      <z-badge variant="outline">{{ role }}</z-badge>
                    }
                  </div>
                </button>
              }
            </div>
          }

          <z-separator class="my-4" />
          <button
            z-button
            variant="destructive"
            class="w-full"
            type="button"
            (click)="onLogout()"
          >
            <lucide-icon [img]="logoutIcon" [size]="18" />
            <span>Abmelden</span>
          </button>
        }
      </z-dialog>
    </div>
  `,
})
export class AppShellComponent {
  protected readonly auth = inject(AuthService);
  protected readonly theme = inject(ThemeService);
  private readonly router = inject(Router);

  protected readonly profileOpen = signal(false);
  protected readonly tabletIcon = Tablet;
  protected readonly logoutIcon = LogOut;

  protected readonly canOpenKiosk = computed(() =>
    this.auth.hasAnyRole('member', 'kiosk', 'admin'),
  );

  protected readonly visibleTabs = computed(() =>
    ALL_TABS.filter((tab) => !tab.roles || this.auth.hasAnyRole(...tab.roles)),
  );

  protected readonly themeIcon = computed(() => {
    const pref = this.theme.preference();
    if (pref === 'light') {
      return Sun;
    }
    if (pref === 'dark') {
      return Moon;
    }
    return Monitor;
  });

  protected readonly themeAriaLabel = computed(() => {
    const pref = this.theme.preference();
    if (pref === 'light') {
      return 'Design: Hell (klicken zum Wechseln)';
    }
    if (pref === 'dark') {
      return 'Design: Dunkel (klicken zum Wechseln)';
    }
    return 'Design: System (klicken zum Wechseln)';
  });

  protected navTabClass(active: boolean): string {
    return cn(
      'flex min-h-[44px] min-w-[60px] flex-col items-center justify-center gap-0.5 rounded-lg px-3 py-1 text-[11px] transition-colors no-underline',
      active
        ? 'bg-[var(--surface-muted)] font-semibold text-[var(--text)]'
        : 'font-medium text-[var(--text-muted)] hover:text-[var(--text)]',
    );
  }

  protected async onSwitchDevUser(userId: number): Promise<void> {
    const ok = await this.auth.switchDevUser(userId);
    this.profileOpen.set(false);
    if (ok) {
      await this.router.navigateByUrl(this.auth.defaultRouteForCurrentUser());
    }
  }

  protected async onLogout(): Promise<void> {
    this.profileOpen.set(false);
    await this.auth.logout();
    if (this.auth.authMode() !== 'zitadel') {
      await this.router.navigateByUrl('/login');
    }
  }
}
