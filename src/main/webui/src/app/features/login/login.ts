import { Component, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Beer, ChevronRight, LoaderCircle, LogIn, LucideAngularModule } from 'lucide-angular';
import { AuthService } from '../../core/auth.service';
import {
  ZAvatarComponent,
  ZBadgeComponent,
  ZButtonComponent,
  ZCardComponent,
} from '../../shared/components';

@Component({
  selector: 'app-login',
  standalone: true,
  imports: [
    LucideAngularModule,
    ZAvatarComponent,
    ZBadgeComponent,
    ZButtonComponent,
    ZCardComponent,
  ],
  template: `
    <div class="min-h-screen flex items-center justify-center bg-[var(--bg)] px-4 py-10">
      <z-card class="w-full max-w-sm p-7">
        <div class="flex flex-col items-center text-center">
          <div
            class="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)]"
          >
            <lucide-icon [img]="beerIcon" [size]="32" />
          </div>

          <h1 class="text-[28px] font-bold tracking-tight text-[var(--text)]">
            {{ auth.barName() }}
          </h1>
          <p class="mt-1 text-[14px] text-[var(--text-muted)]">
            @if (auth.isDevMode()) {
              Wähle ein lokales Entwicklerkonto.
            } @else {
              Melde dich an, um fortzufahren.
            }
          </p>
        </div>

        @if (auth.authError(); as error) {
          <div
            role="alert"
            class="mt-5 rounded-xl border border-[var(--danger)]/30 bg-[var(--danger-soft)] px-3.5 py-2.5 text-[13px] font-medium text-[var(--danger)]"
          >
            {{ error }}
          </div>
        }

        <div class="mt-6">
          @if (auth.isDevMode()) {
            @if (auth.devUsers().length === 0) {
              <p class="text-center text-[14px] text-[var(--text-muted)]">
                Keine Dev-Benutzer gefunden.
              </p>
            } @else {
              <div class="space-y-2">
                @for (user of auth.devUsers(); track user.id) {
                  <button
                    type="button"
                    [disabled]="busy()"
                    (click)="selectDevUser(user.id)"
                    class="flex w-full min-h-[56px] items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-3.5 py-2.5 text-left transition-all hover:bg-[var(--surface-muted)] active:scale-[0.99] disabled:opacity-50 cursor-pointer"
                  >
                    <div class="flex min-w-0 items-center gap-3">
                      <z-avatar
                        [name]="user.displayName"
                        [color]="user.avatarColor"
                        size="md"
                      />
                      <div class="min-w-0">
                        <p class="truncate text-[15px] font-semibold text-[var(--text)]">
                          {{ user.displayName }}
                        </p>
                        <div class="mt-0.5 flex flex-wrap gap-1">
                          @for (role of user.roles; track role) {
                            <z-badge variant="secondary">{{ role }}</z-badge>
                          }
                        </div>
                      </div>
                    </div>
                    <lucide-icon
                      [img]="chevronIcon"
                      [size]="18"
                      class="shrink-0 text-[var(--text-muted)]"
                    />
                  </button>
                }
              </div>
            }
          } @else {
            <button
              z-button
              size="lg"
              class="w-full"
              type="button"
              [disabled]="busy()"
              (click)="loginWithZitadel()"
            >
              @if (busy()) {
                <lucide-icon [img]="spinnerIcon" [size]="18" class="animate-spin" />
                <span>Weiterleitung…</span>
              } @else {
                <lucide-icon [img]="loginIcon" [size]="18" />
                <span>Mit Zitadel anmelden</span>
              }
            </button>
          }
        </div>
      </z-card>
    </div>
  `,
})
export class LoginComponent {
  protected readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly busy = signal(false);
  protected readonly beerIcon = Beer;
  protected readonly loginIcon = LogIn;
  protected readonly spinnerIcon = LoaderCircle;
  protected readonly chevronIcon = ChevronRight;

  protected async loginWithZitadel(): Promise<void> {
    this.busy.set(true);
    try {
      await this.auth.login();
    } finally {
      this.busy.set(false);
    }
  }

  protected async selectDevUser(userId: number): Promise<void> {
    this.busy.set(true);
    try {
      const ok = await this.auth.switchDevUser(userId);
      if (ok) {
        await this.router.navigateByUrl(this.auth.defaultRouteForCurrentUser());
      }
    } finally {
      this.busy.set(false);
    }
  }
}
