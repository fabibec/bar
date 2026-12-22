/** Test doubles for WebAuthn credentials; binary fields hold UTF-8 bytes of readable strings. */
export function utf8Buffer(text: string): ArrayBuffer {
  return new TextEncoder().encode(text).buffer as ArrayBuffer;
}

export function fakeAssertion(): Credential {
  return {
    type: 'public-key',
    id: 'ignored',
    rawId: utf8Buffer('cred-1'),
    response: {
      authenticatorData: utf8Buffer('auth'),
      clientDataJSON: utf8Buffer('cdj'),
      signature: utf8Buffer('sig-ok'),
      userHandle: utf8Buffer('user'),
    },
  } as unknown as Credential;
}

export function fakeRegistration(): Credential {
  return {
    type: 'public-key',
    rawId: utf8Buffer('cred-1'),
    response: { attestationObject: utf8Buffer('att'), clientDataJSON: utf8Buffer('cdj') },
  } as unknown as Credential;
}

/**
 * Node 25+ defines its own `localStorage` global (undefined without --localstorage-file), which
 * shadows jsdom's. Specs that exercise the passkey identifier prefill install this in-memory one.
 */
export function installMemoryLocalStorage(): Storage {
  const data = new Map<string, string>();
  const storage: Storage = {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: (key) => data.get(key) ?? null,
    key: (index) => Array.from(data.keys())[index] ?? null,
    removeItem: (key) => {
      data.delete(key);
    },
    setItem: (key, value) => {
      data.set(key, String(value));
    },
  };
  Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true });
  return storage;
}
