import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import {
  type ActivatedRouteSnapshot,
  provideRouter,
  type RouterStateSnapshot,
  UrlTree,
} from '@angular/router';
import { beforeEach, describe, expect, it } from 'vitest';
import type { AppRole, UserDto } from './api.models';
import { authGuard, guestGuard, roleGuard } from './auth.guard';
import { AuthService } from './auth.service';

const dummyRoute = {} as ActivatedRouteSnapshot;

function stateFor(url: string): RouterStateSnapshot {
  return { url } as RouterStateSnapshot;
}

function makeUser(roles: AppRole[]): UserDto {
  return {
    id: 1,
    username: 'tester',
    displayName: 'Tester',
    email: null,
    avatarColor: '#007aff',
    active: true,
    roles,
    createdAt: '2026-01-01T00:00:00Z',
  };
}

describe('authGuard & roleGuard', () => {
  let auth: AuthService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    auth = TestBed.inject(AuthService);
  });

  it('redirects unauthenticated users to /login', () => {
    auth.setStateForTesting({ user: null });
    const result = TestBed.runInInjectionContext(() =>
      authGuard(dummyRoute, stateFor('/dashboard')),
    );
    expect(result instanceof UrlTree).toBe(true);
    expect((result as UrlTree).toString()).toBe('/login');
  });

  it('redirects pending-only users to /pending and allows /pending itself', () => {
    auth.setStateForTesting({ user: makeUser(['pending']) });

    const fromDash = TestBed.runInInjectionContext(() =>
      authGuard(dummyRoute, stateFor('/dashboard')),
    );
    expect(fromDash instanceof UrlTree).toBe(true);
    expect((fromDash as UrlTree).toString()).toBe('/pending');

    const atPending = TestBed.runInInjectionContext(() =>
      authGuard(dummyRoute, stateFor('/pending')),
    );
    expect(atPending).toBe(true);
  });

  it('redirects kiosk-only users to /kiosk when accessing other routes', () => {
    auth.setStateForTesting({ user: makeUser(['kiosk']) });

    const fromDash = TestBed.runInInjectionContext(() =>
      authGuard(dummyRoute, stateFor('/dashboard')),
    );
    expect(fromDash instanceof UrlTree).toBe(true);
    expect((fromDash as UrlTree).toString()).toBe('/kiosk');

    const atKiosk = TestBed.runInInjectionContext(() => authGuard(dummyRoute, stateFor('/kiosk')));
    expect(atKiosk).toBe(true);
  });

  it('enforces roleGuard and redirects unauthorized users safely', () => {
    const adminOnly = roleGuard('admin');

    auth.setStateForTesting({ user: makeUser(['member']) });
    const denied = TestBed.runInInjectionContext(() => adminOnly(dummyRoute, stateFor('/admin')));
    expect(denied instanceof UrlTree).toBe(true);
    expect((denied as UrlTree).toString()).toBe('/dashboard');

    auth.setStateForTesting({ user: makeUser(['admin']) });
    const allowed = TestBed.runInInjectionContext(() => adminOnly(dummyRoute, stateFor('/admin')));
    expect(allowed).toBe(true);
  });

  it('guestGuard redirects authenticated users to their home route', () => {
    auth.setStateForTesting({ user: null });
    expect(TestBed.runInInjectionContext(() => guestGuard(dummyRoute, stateFor('/login')))).toBe(
      true,
    );

    auth.setStateForTesting({ user: makeUser(['member']) });
    const res = TestBed.runInInjectionContext(() => guestGuard(dummyRoute, stateFor('/login')));
    expect((res as UrlTree).toString()).toBe('/dashboard');
  });
});
