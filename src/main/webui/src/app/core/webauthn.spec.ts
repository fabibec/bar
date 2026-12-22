import { describe, expect, it } from 'vitest';
import {
  assertionToJson,
  base64UrlToBuffer,
  bufferToBase64Url,
  registrationToJson,
  toCreationOptions,
  toRequestOptions,
  WebAuthnFormatError,
  webAuthnErrorMessage,
} from './webauthn';
import { utf8Buffer as bytes, fakeAssertion, fakeRegistration } from './webauthn.testing';

function text(buffer: ArrayBuffer | BufferSource): string {
  return new TextDecoder().decode(buffer as ArrayBuffer);
}

describe('base64url helpers', () => {
  it('round-trips binary data without padding', () => {
    const encoded = bufferToBase64Url(new Uint8Array([251, 255, 191, 0, 1]).buffer);
    expect(encoded).toBe('-_-_AAE');
    expect(Array.from(new Uint8Array(base64UrlToBuffer(encoded)))).toEqual([251, 255, 191, 0, 1]);
    expect(bufferToBase64Url(bytes('sig-ok'))).toBe('c2lnLW9r');
  });

  it('rejects standard base64 and injection payloads', () => {
    expect(() => base64UrlToBuffer('YW+j')).toThrow(WebAuthnFormatError);
    expect(() => base64UrlToBuffer('Yw==')).toThrow(WebAuthnFormatError);
    expect(() => base64UrlToBuffer('<script>')).toThrow(WebAuthnFormatError);
  });
});

describe('option conversion', () => {
  it('converts request options binaries and keeps other fields', () => {
    const options = toRequestOptions({
      challenge: 'bG9naW4tY2hhbA',
      rpId: 'bar.example.test',
      userVerification: 'required',
      allowCredentials: [{ type: 'public-key', id: 'Y3JlZC0x', transports: ['internal', 7] }],
    });
    expect(text(options.challenge)).toBe('login-chal');
    expect(options.rpId).toBe('bar.example.test');
    expect(options.userVerification).toBe('required');
    expect(text(options.allowCredentials?.[0].id as ArrayBuffer)).toBe('cred-1');
    expect(options.allowCredentials?.[0].transports).toEqual(['internal']);
  });

  it('converts creation options user id and challenge', () => {
    const options = toCreationOptions({
      challenge: 'cmVnLWNoYWw',
      rp: { id: 'bar.example.test', name: 'ZITADEL' },
      user: { id: 'dXNlcg', name: 'paula', displayName: 'Paula' },
      pubKeyCredParams: [{ type: 'public-key', alg: -7 }],
      excludeCredentials: [{ type: 'public-key', id: 'Y3JlZC0x' }],
    });
    expect(text(options.challenge)).toBe('reg-chal');
    expect(text(options.user.id)).toBe('user');
    expect(options.user.name).toBe('paula');
    expect(options.rp.id).toBe('bar.example.test');
    expect(options.excludeCredentials).toHaveLength(1);
  });

  it('rejects malformed options', () => {
    expect(() => toRequestOptions(undefined)).toThrow(WebAuthnFormatError);
    expect(() => toRequestOptions({ challenge: 42 })).toThrow(WebAuthnFormatError);
    expect(() => toRequestOptions({ challenge: 'YQ', allowCredentials: 'x' })).toThrow(
      WebAuthnFormatError,
    );
    expect(() => toCreationOptions({ challenge: 'YQ', rp: {}, user: {} })).toThrow(
      WebAuthnFormatError,
    );
  });
});

describe('credential serialization', () => {
  it('serializes assertions with base64url fields and rawId as id', () => {
    expect(assertionToJson(fakeAssertion())).toEqual({
      type: 'public-key',
      id: 'Y3JlZC0x',
      rawId: 'Y3JlZC0x',
      response: {
        authenticatorData: 'YXV0aA',
        clientDataJSON: 'Y2Rq',
        signature: 'c2lnLW9r',
        userHandle: 'dXNlcg',
      },
    });
  });

  it('serializes registrations', () => {
    expect(registrationToJson(fakeRegistration())).toEqual({
      type: 'public-key',
      id: 'Y3JlZC0x',
      rawId: 'Y3JlZC0x',
      response: { attestationObject: 'YXR0', clientDataJSON: 'Y2Rq' },
    });
  });

  it('rejects missing or non public-key credentials', () => {
    expect(() => assertionToJson(null)).toThrow(WebAuthnFormatError);
    expect(() => assertionToJson({ type: 'password' } as Credential)).toThrow(WebAuthnFormatError);
  });
});

describe('webAuthnErrorMessage', () => {
  it('maps browser errors to German messages', () => {
    expect(webAuthnErrorMessage(new DOMException('x', 'NotAllowedError'))).toBe(
      'Vorgang abgebrochen oder Zeit abgelaufen.',
    );
    expect(webAuthnErrorMessage(new DOMException('x', 'InvalidStateError'))).toBe(
      'Dieses Gerät ist bereits als Passkey eingerichtet.',
    );
    expect(webAuthnErrorMessage('weird')).toBe('Passkey-Vorgang fehlgeschlagen.');
  });
});
