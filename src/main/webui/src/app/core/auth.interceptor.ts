import type { HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { AuthService, DEV_USER_HEADER } from './auth.service';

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

  if (mode === 'zitadel') {
    const token = authService.getAccessToken();
    if (!token || req.headers.has('Authorization')) {
      return next(req);
    }
    return next(
      req.clone({
        setHeaders: {
          Authorization: `Bearer ${token}`,
        },
      }),
    );
  }

  if (mode === 'dev') {
    const devUserId = authService.devUserId();
    if (devUserId === null || req.headers.has(DEV_USER_HEADER)) {
      return next(req);
    }
    return next(
      req.clone({
        setHeaders: {
          [DEV_USER_HEADER]: String(devUserId),
        },
      }),
    );
  }

  return next(req);
};
