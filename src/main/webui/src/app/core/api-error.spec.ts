import { HttpErrorResponse } from '@angular/common/http';
import { describe, expect, it } from 'vitest';
import { parseApiError } from './api.models';
import { extractBackendErrorMessage } from './auth.service';
import { extractHttpErrorMessage } from './billing.service';
import { extractErrorMessage } from './drinks.service';

/** Same shape as bar.app.common.ErrorResponse on the backend. */
const BACKEND_ERROR = { error: { code: 'invalid_credentials', message: 'Zugangsdaten ungültig' } };

function httpError(body: unknown, status = 400): HttpErrorResponse {
  return new HttpErrorResponse({ error: body, status, statusText: 'Error' });
}

describe('parseApiError', () => {
  it('unwraps the backend error envelope', () => {
    expect(parseApiError(BACKEND_ERROR)).toEqual({
      code: 'invalid_credentials',
      message: 'Zugangsdaten ungültig',
    });
  });

  it('rejects flat, partial and non-object payloads', () => {
    expect(parseApiError({ code: 'x', message: 'flat' })).toBeNull();
    expect(parseApiError({ error: { code: 'x' } })).toBeNull();
    expect(parseApiError({ error: { code: 1, message: 'm' } })).toBeNull();
    expect(parseApiError({ error: 'boom' })).toBeNull();
    expect(parseApiError({ error: [] })).toBeNull();
    expect(parseApiError(null)).toBeNull();
    expect(parseApiError('<html>502</html>')).toBeNull();
  });
});

describe('error message extractors', () => {
  const extractors = [
    ['extractBackendErrorMessage', extractBackendErrorMessage],
    ['extractHttpErrorMessage', extractHttpErrorMessage],
    ['extractErrorMessage', extractErrorMessage],
  ] as const;

  for (const [name, extract] of extractors) {
    it(`${name} shows the backend message`, () => {
      expect(extract(httpError(BACKEND_ERROR), 'Fallback')).toBe('Zugangsdaten ungültig');
    });

    it(`${name} falls back for blank messages and unknown bodies`, () => {
      expect(extract(httpError({ error: { code: 'x', message: '   ' } }), 'Fallback')).toBe(
        'Fallback',
      );
      expect(extract(httpError('<html>Bad Gateway</html>', 502), 'Fallback')).toBe('Fallback');
      expect(extract(new Error('boom'), 'Fallback')).toBe('Fallback');
    });
  }
});
