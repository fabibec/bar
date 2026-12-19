import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { authInterceptor, isSameOriginApiUrl } from './auth.interceptor';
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

  it('attaches Bearer token for same-origin /api/ requests in zitadel mode', () => {
    auth.setStateForTesting({
      config: {
        authMode: 'zitadel',
        zitadelIssuer: 'https://auth.example.test',
        zitadelClientId: 'bar-web',
        zitadelScope: 'openid profile email',
        barName: 'Bar',
      },
      token: 'secret-jwt-token',
    });

    http.get('/api/users').subscribe();
    const req = httpMock.expectOne('/api/users');
    expect(req.request.headers.get('Authorization')).toBe('Bearer secret-jwt-token');
    req.flush([]);
  });

  it('never leaks Bearer token to external hosts', () => {
    auth.setStateForTesting({
      config: {
        authMode: 'zitadel',
        zitadelIssuer: 'https://auth.example.test',
        zitadelClientId: 'bar-web',
        zitadelScope: 'openid profile email',
        barName: 'Bar',
      },
      token: 'secret-jwt-token',
    });

    http.get('https://external.example/api/data').subscribe();
    const req = httpMock.expectOne('https://external.example/api/data');
    expect(req.request.headers.has('Authorization')).toBe(false);
    req.flush({});
  });

  it('attaches X-Dev-User-Id only for same-origin /api/ in dev mode', () => {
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
    apiReq.flush([]);

    http.get('https://external.example/api/users/directory').subscribe();
    const extReq = httpMock.expectOne('https://external.example/api/users/directory');
    expect(extReq.request.headers.has(DEV_USER_HEADER)).toBe(false);
    extReq.flush([]);
  });
});
