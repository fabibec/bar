import { Component, inject, type OnInit } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { LoaderCircle, LucideAngularModule } from 'lucide-angular';
import { AuthService } from '../../core/auth.service';
import { ZCardComponent } from '../../shared/components';

@Component({
  selector: 'app-auth-callback',
  standalone: true,
  imports: [RouterLink, LucideAngularModule, ZCardComponent],
  template: `
    <div class="min-h-screen flex items-center justify-center bg-[var(--bg)] px-4">
      <z-card class="w-full max-w-sm p-7 text-center">
        <div
          class="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text)]"
        >
          <lucide-icon [img]="spinnerIcon" [size]="22" class="animate-spin" />
        </div>
        <h1 class="text-[18px] font-semibold tracking-tight text-[var(--text)]">
          Weiterleitung…
        </h1>
        <p class="mt-2 text-[13px] text-[var(--text-muted)]">
          Du wirst automatisch weitergeleitet.
        </p>
        <a
          routerLink="/login"
          class="mt-4 inline-block text-[13px] font-medium text-[var(--text)] underline underline-offset-4"
        >
          Zur Anmeldung
        </a>
      </z-card>
    </div>
  `,
})
export class AuthCallbackComponent implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly spinnerIcon = LoaderCircle;

  async ngOnInit(): Promise<void> {
    if (!this.auth.initialized()) {
      await this.auth.initialize();
    }
    const target = this.auth.isAuthenticated() ? this.auth.defaultRouteForCurrentUser() : '/login';
    await this.router.navigateByUrl(target, { replaceUrl: true });
  }
}
