import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { isRecord } from './api.models';
import { registrationToJson, toCreationOptions, WEBAUTHN, WebAuthnFormatError } from './webauthn';

export interface PasskeyDto {
  id: string;
  name: string;
}

function isPasskeyDto(value: unknown): value is PasskeyDto {
  return isRecord(value) && typeof value['id'] === 'string' && typeof value['name'] === 'string';
}

/** Passkey management for the signed-in user (Face ID, fingerprint, security keys). */
@Injectable({ providedIn: 'root' })
export class PasskeyService {
  private readonly http = inject(HttpClient);
  private readonly webAuthn = inject(WEBAUTHN);

  async list(): Promise<PasskeyDto[]> {
    const raw = await firstValueFrom(this.http.get<unknown>('/api/auth/passkeys'));
    if (!Array.isArray(raw) || !raw.every(isPasskeyDto)) {
      throw new WebAuthnFormatError();
    }
    return raw;
  }

  /** Runs the full registration: server options, browser prompt, server verification. */
  async register(name: string): Promise<void> {
    const started = await firstValueFrom(
      this.http.post<unknown>('/api/auth/passkeys/register/start', {}),
    );
    if (!isRecord(started) || typeof started['passkeyId'] !== 'string') {
      throw new WebAuthnFormatError();
    }
    const options = toCreationOptions(started['publicKey']);
    const credential = registrationToJson(await this.webAuthn.create(options));
    await firstValueFrom(
      this.http.post<void>('/api/auth/passkeys/register/finish', {
        passkeyId: started['passkeyId'],
        name,
        credential,
      }),
    );
  }

  async remove(id: string): Promise<void> {
    await firstValueFrom(this.http.delete<void>(`/api/auth/passkeys/${encodeURIComponent(id)}`));
  }
}
