import { InjectionToken } from '@angular/core';

/** Browser WebAuthn API, injectable so tests can replace the platform authenticator. */
export interface WebAuthnApi {
  supported(): boolean;
  create(options: PublicKeyCredentialCreationOptions): Promise<Credential | null>;
  get(options: PublicKeyCredentialRequestOptions): Promise<Credential | null>;
}

export const WEBAUTHN = new InjectionToken<WebAuthnApi>('WEBAUTHN', {
  providedIn: 'root',
  factory: () => ({
    supported: () =>
      typeof window !== 'undefined' &&
      window.isSecureContext &&
      typeof window.PublicKeyCredential === 'function' &&
      typeof navigator.credentials?.create === 'function',
    create: (publicKey) => navigator.credentials.create({ publicKey }),
    get: (publicKey) => navigator.credentials.get({ publicKey }),
  }),
});

const BASE64URL = /^[A-Za-z0-9_-]*$/;

export function base64UrlToBuffer(value: string): ArrayBuffer {
  if (!BASE64URL.test(value)) {
    throw new WebAuthnFormatError();
  }
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '='.repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.buffer;
}

export function bufferToBase64Url(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export class WebAuthnFormatError extends Error {
  constructor() {
    super('invalid_webauthn_options');
  }
}

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireString(obj: JsonObject, key: string): string {
  const value = obj[key];
  if (typeof value !== 'string' || value.length === 0) {
    throw new WebAuthnFormatError();
  }
  return value;
}

function convertDescriptors(value: unknown): PublicKeyCredentialDescriptor[] | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (!Array.isArray(value)) {
    throw new WebAuthnFormatError();
  }
  return value.map((entry) => {
    if (!isObject(entry)) {
      throw new WebAuthnFormatError();
    }
    const descriptor: PublicKeyCredentialDescriptor = {
      type: 'public-key',
      id: base64UrlToBuffer(requireString(entry, 'id')),
    };
    if (Array.isArray(entry['transports'])) {
      descriptor.transports = entry['transports'].filter(
        (t): t is AuthenticatorTransport => typeof t === 'string',
      );
    }
    return descriptor;
  });
}

/** Converts Zitadel's JSON creation options (base64url binaries) for navigator.credentials.create. */
export function toCreationOptions(raw: unknown): PublicKeyCredentialCreationOptions {
  if (!isObject(raw) || !isObject(raw['rp']) || !isObject(raw['user'])) {
    throw new WebAuthnFormatError();
  }
  const user = raw['user'];
  if (!Array.isArray(raw['pubKeyCredParams'])) {
    throw new WebAuthnFormatError();
  }
  return {
    ...(raw as object),
    challenge: base64UrlToBuffer(requireString(raw, 'challenge')),
    rp: raw['rp'] as unknown as PublicKeyCredentialRpEntity,
    user: {
      id: base64UrlToBuffer(requireString(user, 'id')),
      name: requireString(user, 'name'),
      displayName: typeof user['displayName'] === 'string' ? user['displayName'] : '',
    },
    pubKeyCredParams: raw['pubKeyCredParams'] as PublicKeyCredentialParameters[],
    excludeCredentials: convertDescriptors(raw['excludeCredentials']),
  } as PublicKeyCredentialCreationOptions;
}

/** Converts Zitadel's JSON request options (base64url binaries) for navigator.credentials.get. */
export function toRequestOptions(raw: unknown): PublicKeyCredentialRequestOptions {
  if (!isObject(raw)) {
    throw new WebAuthnFormatError();
  }
  return {
    ...(raw as object),
    challenge: base64UrlToBuffer(requireString(raw, 'challenge')),
    allowCredentials: convertDescriptors(raw['allowCredentials']),
  } as PublicKeyCredentialRequestOptions;
}

function requirePublicKeyCredential(credential: Credential | null): PublicKeyCredential {
  if (credential?.type !== 'public-key' || !('rawId' in credential)) {
    throw new WebAuthnFormatError();
  }
  return credential as PublicKeyCredential;
}

/** Serializes the result of navigator.credentials.create for the backend. */
export function registrationToJson(credential: Credential | null): JsonObject {
  const pk = requirePublicKeyCredential(credential);
  const response = pk.response as AuthenticatorAttestationResponse;
  const rawId = bufferToBase64Url(pk.rawId);
  return {
    type: 'public-key',
    id: rawId,
    rawId,
    response: {
      attestationObject: bufferToBase64Url(response.attestationObject),
      clientDataJSON: bufferToBase64Url(response.clientDataJSON),
    },
  };
}

/** Serializes the result of navigator.credentials.get for the backend. */
export function assertionToJson(credential: Credential | null): JsonObject {
  const pk = requirePublicKeyCredential(credential);
  const response = pk.response as AuthenticatorAssertionResponse;
  const rawId = bufferToBase64Url(pk.rawId);
  return {
    type: 'public-key',
    id: rawId,
    rawId,
    response: {
      authenticatorData: bufferToBase64Url(response.authenticatorData),
      clientDataJSON: bufferToBase64Url(response.clientDataJSON),
      signature: bufferToBase64Url(response.signature),
      userHandle: response.userHandle ? bufferToBase64Url(response.userHandle) : null,
    },
  };
}

/** User-facing message for errors thrown by navigator.credentials. */
export function webAuthnErrorMessage(err: unknown): string {
  const name = err instanceof DOMException || err instanceof Error ? err.name : '';
  switch (name) {
    case 'NotAllowedError':
      return 'Vorgang abgebrochen oder Zeit abgelaufen.';
    case 'InvalidStateError':
      return 'Dieses Gerät ist bereits als Passkey eingerichtet.';
    case 'SecurityError':
      return 'Passkeys sind auf dieser Adresse nicht verfügbar.';
    default:
      return 'Passkey-Vorgang fehlgeschlagen.';
  }
}
