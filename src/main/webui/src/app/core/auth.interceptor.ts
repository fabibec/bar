import type { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { AuthService, DEV_USER_HEADER } from './auth.service';

export const CSRF_GUARD_HEADER = 'X-Requested-With';
export const CSRF_GUARD_VALUE = 'bar-webapp';

export function isSameOriginApiUrl(rawUrl: string, origin = window.location.origin): boolean {
  if (!rawUrl) {
    return false;
  }
  try {
    const resolved = new URL(rawUrl, origin);
    return resolved.origin === origin && resolved.pathname.startsWith('/api/');
  } catch {
    return false;
  }
}

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  if (!isSameOriginApiUrl(req.url)) {
    return next(req);
  }

  const authService = inject(AuthService);
  const mode = authService.authMode();
  const headersToSet: Record<string, string> = {};

  if (!req.headers.has(CSRF_GUARD_HEADER)) {
    headersToSet[CSRF_GUARD_HEADER] = CSRF_GUARD_VALUE;
  }

  if (mode === 'dev') {
    const devUserId = authService.devUserId();
    if (devUserId !== null && !req.headers.has(DEV_USER_HEADER)) {
      headersToSet[DEV_USER_HEADER] = String(devUserId);
    }
  }

  return next(
    req.clone({
      withCredentials: true,
      setHeaders: headersToSet,
    }),
  );
};
