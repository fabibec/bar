import { Component, computed, inject } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { SwUpdate, type VersionReadyEvent } from '@angular/service-worker';
import { filter, map, startWith } from 'rxjs';
import { LoggerService } from './core/logger.service';
import { SmarthomeService } from './core/smarthome.service';
import { AppShellComponent } from './layout/app-shell.component';
import { ToastContainerComponent } from './shared/components';

const CHROMELESS_PREFIXES = ['/login', '/auth/callback', '/pending', '/kiosk'];

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, AppShellComponent, ToastContainerComponent],
  templateUrl: './app.html',
  styleUrl: './app.css',
})
export class App {
  private readonly router = inject(Router);
  private readonly swUpdate = inject(SwUpdate, { optional: true });
  private readonly logger = inject(LoggerService);
  // Keep SmarthomeService instantiated so authenticated users receive live updates.
  protected readonly _smarthome = inject(SmarthomeService);

  private readonly currentUrl = toSignal(
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map((event) => event.urlAfterRedirects),
      startWith(this.router.url),
    ),
    { initialValue: this.router.url },
  );

  protected readonly showShell = computed(() => {
    const path = this.currentUrl().split('?')[0];
    return !CHROMELESS_PREFIXES.some((prefix) => path === prefix || path.startsWith(`${prefix}/`));
  });

  constructor() {
    if (this.swUpdate?.isEnabled) {
      this.swUpdate.versionUpdates
        .pipe(
          filter((event): event is VersionReadyEvent => event.type === 'VERSION_READY'),
          takeUntilDestroyed(),
        )
        .subscribe(() => {
          void this.swUpdate
            ?.activateUpdate()
            .then(() => {
              window.location.reload();
            })
            .catch((err) => {
              this.logger.warn('pwa', 'sw_activate_failed', { err });
            });
        });
    }
  }
}
