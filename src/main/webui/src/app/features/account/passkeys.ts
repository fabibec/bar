import { Component, inject, type OnInit, signal } from '@angular/core';
import { Fingerprint, LoaderCircle, LucideAngularModule, Trash2 } from 'lucide-angular';
import { AuthService, extractBackendErrorMessage } from '../../core/auth.service';
import { LoggerService } from '../../core/logger.service';
import { type PasskeyDto, PasskeyService } from '../../core/passkey.service';
import { ToastService } from '../../core/toast.service';
import { WebAuthnFormatError, webAuthnErrorMessage } from '../../core/webauthn';
import {
  ZButtonComponent,
  ZCardComponent,
  ZCardContentDirective,
  ZCardDescriptionDirective,
  ZCardHeaderDirective,
  ZCardTitleDirective,
  ZInputDirective,
} from '../../shared/components';

const MAX_NAME_LENGTH = 60;

function errorMessage(err: unknown, fallback: string): string {
  if (err instanceof WebAuthnFormatError) {
    return 'Ungültige Antwort vom Server erhalten.';
  }
  if (err instanceof DOMException) {
    return webAuthnErrorMessage(err);
  }
  return extractBackendErrorMessage(err, fallback);
}

/** Lets the signed-in user add and remove passkeys (Face ID, fingerprint, security keys). */
@Component({
  selector: 'app-passkey-manager',
  standalone: true,
  imports: [
    LucideAngularModule,
    ZButtonComponent,
    ZCardComponent,
    ZCardContentDirective,
    ZCardDescriptionDirective,
    ZCardHeaderDirective,
    ZCardTitleDirective,
    ZInputDirective,
  ],
  template: `
    <z-card [padded]="false" class="overflow-hidden" data-testid="passkey-card">
      <div z-card-header class="border-b border-[var(--border)] pb-4">
        <h2 z-card-title>Face ID &amp; Fingerabdruck</h2>
        <p z-card-description>Melde dich ohne Passwort mit einem Passkey dieses Geräts an</p>
      </div>
      <div z-card-content class="space-y-4 pt-5">
        @if (loading()) {
          <p class="text-[13px] text-[var(--text-muted)]">Lade Passkeys…</p>
        } @else if (passkeys().length === 0) {
          <p class="text-[13px] text-[var(--text-muted)]" data-testid="passkey-empty">
            Noch kein Passkey eingerichtet.
          </p>
        } @else {
          <ul class="divide-y divide-[var(--border)]" data-testid="passkey-list">
            @for (pk of passkeys(); track pk.id) {
              <li class="flex items-center justify-between gap-3 py-2">
                <span class="flex items-center gap-2 text-[14px] text-[var(--text)]">
                  <lucide-icon [img]="fingerprintIcon" [size]="16" />
                  {{ pk.name }}
                </span>
                <button
                  z-button
                  variant="ghost"
                  size="icon"
                  type="button"
                  [attr.aria-label]="'Passkey ' + pk.name + ' entfernen'"
                  [attr.data-testid]="'passkey-remove-' + pk.id"
                  [disabled]="busy()"
                  (click)="remove(pk)"
                >
                  <lucide-icon [img]="trashIcon" [size]="16" />
                </button>
              </li>
            }
          </ul>
        }

        <form class="flex flex-col gap-2 sm:flex-row" (submit)="add($event)" novalidate>
          <input
            z-input
            type="text"
            class="flex-1"
            placeholder="Name, z. B. iPhone"
            aria-label="Name des Passkeys"
            data-testid="passkey-name"
            [attr.maxlength]="maxNameLength"
            [value]="name()"
            (input)="name.set($any($event.target).value)"
            [disabled]="busy()"
          />
          <button z-button type="submit" data-testid="passkey-add" [disabled]="busy()">
            @if (busy()) {
              <lucide-icon [img]="spinnerIcon" [size]="16" class="animate-spin" />
            } @else {
              <lucide-icon [img]="fingerprintIcon" [size]="16" />
            }
            <span>Passkey hinzufügen</span>
          </button>
        </form>
      </div>
    </z-card>
  `,
})
export class PasskeyManagerComponent implements OnInit {
  private readonly passkeyService = inject(PasskeyService);
  private readonly auth = inject(AuthService);
  private readonly toast = inject(ToastService);
  private readonly logger = inject(LoggerService);

  protected readonly fingerprintIcon = Fingerprint;
  protected readonly trashIcon = Trash2;
  protected readonly spinnerIcon = LoaderCircle;
  protected readonly maxNameLength = MAX_NAME_LENGTH;

  protected readonly passkeys = signal<PasskeyDto[]>([]);
  protected readonly loading = signal(true);
  protected readonly busy = signal(false);
  protected readonly name = signal('');

  async ngOnInit(): Promise<void> {
    await this.reload();
  }

  protected async add(event: Event): Promise<void> {
    event.preventDefault();
    if (this.busy()) {
      return;
    }
    this.busy.set(true);
    try {
      await this.passkeyService.register(this.name().trim().slice(0, MAX_NAME_LENGTH));
      this.name.set('');
      const user = this.auth.currentUser();
      if (user) {
        this.auth.rememberPasskeyIdentifier(user.email || user.username);
      }
      this.toast.success('Passkey eingerichtet.');
      await this.reload();
    } catch (err) {
      this.logger.warn('passkey', 'register_failed', {
        reason: err instanceof Error ? err.name : 'unknown',
      });
      this.toast.error(errorMessage(err, 'Passkey konnte nicht eingerichtet werden.'));
    } finally {
      this.busy.set(false);
    }
  }

  protected async remove(passkey: PasskeyDto): Promise<void> {
    if (this.busy()) {
      return;
    }
    this.busy.set(true);
    try {
      await this.passkeyService.remove(passkey.id);
      this.toast.success('Passkey entfernt.');
      await this.reload();
    } catch (err) {
      this.toast.error(errorMessage(err, 'Passkey konnte nicht entfernt werden.'));
    } finally {
      this.busy.set(false);
    }
  }

  private async reload(): Promise<void> {
    this.loading.set(true);
    try {
      this.passkeys.set(await this.passkeyService.list());
    } catch (err) {
      this.toast.error(errorMessage(err, 'Passkeys konnten nicht geladen werden.'));
    } finally {
      this.loading.set(false);
    }
  }
}
