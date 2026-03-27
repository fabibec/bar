import { inject } from '@angular/core';
import { Router, CanActivateFn } from '@angular/router';
import { AuthService } from './auth.service';
import Keycloak from 'keycloak-js';

export const authGuard: CanActivateFn = async (route) => {
  const authService = inject(AuthService);
  const router = inject(Router);
  const keycloak = inject(Keycloak);

  if (keycloak.authenticated) {
    if (authService.roles().length === 0) {
        authService.roles.set(keycloak.realmAccess?.roles || []);
        authService.isAuthenticated.set(true);
    }

    if (authService.hasRole('pending') && !authService.hasRole('user') && !authService.hasRole('admin')) {
      const targetUrl = route.url.map(segment => segment.path).join('/');
      if (targetUrl === 'dashboard' || targetUrl === 'pending') {
        return true;
      }
      
      router.navigate(['/dashboard']);
      return false;
    }
    return true;
  }

  authService.login();
  return false;
};

export const roleGuard = (role: string): CanActivateFn => {
  return async () => {
    const authService = inject(AuthService);
    const router = inject(Router);

    if (authService.hasRole(role)) {
      return true;
    }

    router.navigate(['/']);
    return false;
  };
};
