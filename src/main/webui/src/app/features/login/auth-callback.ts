import { Component, inject, type OnInit, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AlertCircle, LoaderCircle, LucideAngularModule } from 'lucide-angular';
import { AuthService } from '../../core/auth.service';
import { ZButtonComponent, ZCardComponent } from '../../shared/components';

@Component({
  selector: 'app-auth-callback',
  standalone: true,
  imports: [RouterLink, LucideAngularModule, ZButtonComponent, ZCardComponent],
  template: `
    <div class="min-h-screen flex items-center justify-center bg-[var(--bg)] px-4">
      <z-card class="w-full max-w-sm p-7 text-center">
        @if (error(); as err) {
          <div
            class="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--danger-soft)] text-[var(--danger)]"
          >
            <lucide-icon [img]="errorIcon" [size]="28" />
          </div>
          <h1 class="text-[20px] font-semibold tracking-tight text-[var(--text)]">
            Anmeldung fehlgeschlagen
          </h1>
          <p class="mt-2 text-[14px] text-[var(--text-muted)]">{{ err }}</p>
          <a z-button class="mt-6 w-full no-underline" routerLink="/login">
            Zurück zur Anmeldung
          </a>
        } @else {
          <div
            class="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)]"
          >
            <lucide-icon [img]="spinnerIcon" [size]="28" class="animate-spin" />
          </div>
          <h1 class="text-[20px] font-semibold tracking-tight text-[var(--text)]">
            Anmeldung wird abgeschlossen…
          </h1>
          <p class="mt-2 text-[14px] text-[var(--text-muted)]">
            Einen Moment bitte.
          </p>
        }
      </z-card>
    </div>
  `,
})
export class AuthCallbackComponent implements OnInit {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  protected readonly error = signal<string | null>(null);
  protected readonly spinnerIcon = LoaderCircle;
  protected readonly errorIcon = AlertCircle;

  async ngOnInit(): Promise<void> {
    const ok = await this.auth.handleCallback();
    if (ok) {
      await this.router.navigateByUrl(this.auth.defaultRouteForCurrentUser());
    } else {
      this.error.set(this.auth.authError() ?? 'Die Anmeldung konnte nicht abgeschlossen werden.');
    }
  }
}
