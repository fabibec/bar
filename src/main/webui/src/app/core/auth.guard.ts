import { inject } from '@angular/core';
import { type CanActivateFn, Router } from '@angular/router';
import type { AppRole } from './api.models';
import { AuthService } from './auth.service';

export const authGuard: CanActivateFn = (_route, state) => {
  const auth = inject(AuthService);
  const router = inject(Router);

  if (!auth.isAuthenticated()) {
    return router.createUrlTree(['/login']);
  }

  const targetPath = state.url.split('?')[0];

  if (auth.isPendingOnly()) {
    return targetPath === '/pending' ? true : router.createUrlTree(['/pending']);
  }

  if (targetPath === '/pending') {
    return router.createUrlTree([auth.defaultRouteForCurrentUser()]);
  }

  if (auth.isKioskOnly() && targetPath !== '/kiosk') {
    return router.createUrlTree(['/kiosk']);
  }

  return true;
};

export const roleGuard =
  (...allowedRoles: AppRole[]): CanActivateFn =>
  () => {
    const auth = inject(AuthService);
    const router = inject(Router);

    if (!auth.isAuthenticated()) {
      return router.createUrlTree(['/login']);
    }

    if (auth.isPendingOnly()) {
      return router.createUrlTree(['/pending']);
    }

    if (auth.hasAnyRole(...allowedRoles)) {
      return true;
    }

    return router.createUrlTree([auth.isKioskOnly() ? '/kiosk' : '/dashboard']);
  };

export const guestGuard: CanActivateFn = () => {
  const auth = inject(AuthService);
  const router = inject(Router);

  if (!auth.isAuthenticated()) {
    return true;
  }

  return router.createUrlTree([auth.defaultRouteForCurrentUser()]);
};
