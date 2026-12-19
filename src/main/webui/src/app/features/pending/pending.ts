import { Component, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Clock, LogOut, LucideAngularModule, RefreshCw } from 'lucide-angular';
import { AuthService } from '../../core/auth.service';
import { ToastService } from '../../core/toast.service';
import { ZButtonComponent, ZCardComponent } from '../../shared/components';

@Component({
  selector: 'app-pending',
  standalone: true,
  imports: [LucideAngularModule, ZButtonComponent, ZCardComponent],
  template: `
    <div class="min-h-screen flex items-center justify-center bg-[var(--bg)] px-4 py-10">
      <z-card class="w-full max-w-sm p-7 text-center">
        <div
          class="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-[var(--warning-soft)] text-[var(--warning)]"
        >
          <lucide-icon [img]="clockIcon" [size]="32" />
        </div>

        <h1 class="text-[22px] font-bold tracking-tight text-[var(--text)]">
          Warten auf Freischaltung
        </h1>
        <p class="mt-2 text-[14px] leading-relaxed text-[var(--text-muted)]">
          Dein Konto ist angemeldet, benötigt aber noch die Freigabe durch einen Administrator.
        </p>

        @if (auth.currentUser(); as user) {
          <p class="mt-3 text-[13px] font-medium text-[var(--text-muted)]">
            Angemeldet als {{ user.displayName }}
          </p>
        }

        <div class="mt-6 flex flex-col gap-2.5">
          <button
            z-button
            class="w-full"
            type="button"
            [disabled]="checking()"
            (click)="refreshStatus()"
          >
            <lucide-icon
              [img]="refreshIcon"
              [size]="18"
              [class.animate-spin]="checking()"
            />
            <span>Status aktualisieren</span>
          </button>

          <button
            z-button
            variant="secondary"
            class="w-full"
            type="button"
            (click)="logout()"
          >
            <lucide-icon [img]="logoutIcon" [size]="18" />
            <span>Abmelden</span>
          </button>
        </div>
      </z-card>
    </div>
  `,
})
export class PendingComponent {
  protected readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly toast = inject(ToastService);

  protected readonly checking = signal(false);
  protected readonly clockIcon = Clock;
  protected readonly refreshIcon = RefreshCw;
  protected readonly logoutIcon = LogOut;

  protected async refreshStatus(): Promise<void> {
    this.checking.set(true);
    try {
      const ok = await this.auth.refreshProfile();
      if (!ok) {
        this.toast.error('Status konnte nicht aktualisiert werden.');
        return;
      }
      if (!this.auth.isPendingOnly()) {
        this.toast.success('Konto wurde freigeschaltet!');
        await this.router.navigateByUrl(this.auth.defaultRouteForCurrentUser());
      } else {
        this.toast.info('Noch nicht freigeschaltet.');
      }
    } finally {
      this.checking.set(false);
    }
  }

  protected async logout(): Promise<void> {
    await this.auth.logout();
    if (this.auth.authMode() !== 'zitadel') {
      await this.router.navigateByUrl('/login');
    }
  }
}
