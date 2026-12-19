import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { AppConfigDto, UserDto } from './api.models';
import { AuthService, DEV_USER_HEADER, DEV_USER_SESSION_KEY } from './auth.service';

const DEV_CONFIG: AppConfigDto = {
  authMode: 'dev',
  zitadelIssuer: '',
  zitadelClientId: '',
  zitadelScope: 'openid profile email',
  barName: 'Test Bar',
};

function makeUser(roles: UserDto['roles'], id = 1): UserDto {
  return {
    id,
    username: `user-${id}`,
    displayName: `User ${id}`,
    email: `user${id}@example.test`,
    avatarColor: '#007aff',
    active: true,
    roles,
    createdAt: '2026-01-01T00:00:00Z',
  };
}

describe('AuthService', () => {
  let service: AuthService;
  let httpMock: HttpTestingController;

  beforeEach(() => {
    sessionStorage.clear();
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(AuthService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    httpMock.verify();
    sessionStorage.clear();
  });

  it('identifies pending-only users correctly', () => {
    service.setStateForTesting({ config: DEV_CONFIG, user: makeUser(['pending']) });
    expect(service.isPendingOnly()).toBe(true);
    expect(service.isKioskOnly()).toBe(false);
    expect(service.defaultRouteForCurrentUser()).toBe('/pending');

    service.setStateForTesting({ user: makeUser(['pending', 'member']) });
    expect(service.isPendingOnly()).toBe(false);
    expect(service.defaultRouteForCurrentUser()).toBe('/dashboard');
  });

  it('identifies kiosk-only users correctly', () => {
    service.setStateForTesting({ config: DEV_CONFIG, user: makeUser(['kiosk']) });
    expect(service.isKioskOnly()).toBe(true);
    expect(service.isPendingOnly()).toBe(false);
    expect(service.defaultRouteForCurrentUser()).toBe('/kiosk');

    service.setStateForTesting({ user: makeUser(['kiosk', 'member']) });
    expect(service.isKioskOnly()).toBe(false);
    expect(service.defaultRouteForCurrentUser()).toBe('/dashboard');
  });

  it('checks single and multiple roles', () => {
    service.setStateForTesting({ config: DEV_CONFIG, user: makeUser(['member', 'treasurer']) });
    expect(service.hasRole('member')).toBe(true);
    expect(service.hasRole('admin')).toBe(false);
    expect(service.hasAnyRole('admin', 'treasurer')).toBe(true);
    expect(service.hasAnyRole('admin', 'kiosk')).toBe(false);
  });

  it('switches dev user, persists id in sessionStorage, and sends X-Dev-User-Id header', async () => {
    service.setStateForTesting({ config: DEV_CONFIG, user: null, devUserId: null });

    const promise = service.switchDevUser(42);
    const req = httpMock.expectOne('/api/me');
    expect(req.request.headers.get(DEV_USER_HEADER)).toBe('42');
    req.flush(makeUser(['member', 'admin'], 42));

    const ok = await promise;
    expect(ok).toBe(true);
    expect(sessionStorage.getItem(DEV_USER_SESSION_KEY)).toBe('42');
    expect(service.devUserId()).toBe(42);
    expect(service.currentUser()?.id).toBe(42);
    expect(service.hasRole('admin')).toBe(true);
  });

  it('rejects invalid dev user ids without calling backend', async () => {
    service.setStateForTesting({ config: DEV_CONFIG, user: null, devUserId: null });
    expect(await service.switchDevUser(0)).toBe(false);
    expect(await service.switchDevUser(-5)).toBe(false);
    expect(await service.switchDevUser(1.5)).toBe(false);
  });
});
