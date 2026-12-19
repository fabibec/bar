import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  authInterceptor,
  CSRF_GUARD_HEADER,
  CSRF_GUARD_VALUE,
  isSameOriginApiUrl,
} from './auth.interceptor';
import { AuthService, DEV_USER_HEADER } from './auth.service';

describe('authInterceptor', () => {
  let http: HttpClient;
  let httpMock: HttpTestingController;
  let auth: AuthService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpClient);
    httpMock = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthService);
  });

  afterEach(() => {
    httpMock.verify();
  });

  it('detects only same-origin /api/ URLs', () => {
    const origin = 'http://localhost:8080';
    expect(isSameOriginApiUrl('/api/me', origin)).toBe(true);
    expect(isSameOriginApiUrl('http://localhost:8080/api/users', origin)).toBe(true);
    expect(isSameOriginApiUrl('https://evil.example/api/me', origin)).toBe(false);
    expect(isSameOriginApiUrl('http://localhost:9000/api/me', origin)).toBe(false);
    expect(isSameOriginApiUrl('/assets/logo.png', origin)).toBe(false);
    expect(isSameOriginApiUrl('', origin)).toBe(false);
  });

  it('sets X-Requested-With and withCredentials on same-origin /api/ requests in zitadel mode', () => {
    auth.setStateForTesting({
      config: {
        authMode: 'zitadel',
        zitadelIssuer: 'https://auth.example.test',
        zitadelClientId: 'bar-web',
        zitadelScope: 'openid profile email',
        barName: 'Bar',
      },
    });

    http.post('/api/auth/login', { identifier: 'a', password: 'b' }).subscribe();
    const req = httpMock.expectOne('/api/auth/login');
    expect(req.request.headers.get(CSRF_GUARD_HEADER)).toBe(CSRF_GUARD_VALUE);
    expect(req.request.withCredentials).toBe(true);
    expect(req.request.headers.has('Authorization')).toBe(false);
    req.flush({});
  });

  it('never leaks CSRF header or credentials to external hosts', () => {
    auth.setStateForTesting({
      config: {
        authMode: 'zitadel',
        zitadelIssuer: 'https://auth.example.test',
        zitadelClientId: 'bar-web',
        zitadelScope: 'openid profile email',
        barName: 'Bar',
      },
    });

    http.get('https://external.example/api/data').subscribe();
    const req = httpMock.expectOne('https://external.example/api/data');
    expect(req.request.headers.has(CSRF_GUARD_HEADER)).toBe(false);
    expect(req.request.headers.has('Authorization')).toBe(false);
    expect(req.request.withCredentials).toBe(false);
    req.flush({});
  });

  it('attaches X-Dev-User-Id, X-Requested-With, and withCredentials only for same-origin /api/ in dev mode', () => {
    auth.setStateForTesting({
      config: {
        authMode: 'dev',
        zitadelIssuer: '',
        zitadelClientId: '',
        zitadelScope: 'openid profile email',
        barName: 'Bar',
      },
      devUserId: 7,
    });

    http.get('/api/users/directory').subscribe();
    const apiReq = httpMock.expectOne('/api/users/directory');
    expect(apiReq.request.headers.get(DEV_USER_HEADER)).toBe('7');
    expect(apiReq.request.headers.get(CSRF_GUARD_HEADER)).toBe(CSRF_GUARD_VALUE);
    expect(apiReq.request.withCredentials).toBe(true);
    apiReq.flush([]);

    http.get('https://external.example/api/users/directory').subscribe();
    const extReq = httpMock.expectOne('https://external.example/api/users/directory');
    expect(extReq.request.headers.has(DEV_USER_HEADER)).toBe(false);
    expect(extReq.request.headers.has(CSRF_GUARD_HEADER)).toBe(false);
    expect(extReq.request.withCredentials).toBe(false);
    extReq.flush([]);
  });
});
