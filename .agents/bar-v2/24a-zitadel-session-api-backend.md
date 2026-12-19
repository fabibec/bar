# 24a-zitadel-session-api-backend: Zitadel Session API v2 BFF Auth

**TL;DR:** Replaces browser-redirect OIDC login with a backend-for-frontend (BFF) Zitadel Session API v2 flow backed by an `HttpOnly` `BAR_SESSION` cookie, supporting email/password login, self-registration, Google & Apple IDP Intents v2, WebSocket `/ws/devices` auth, and intact `dev` mode.

## What changed
- Config & DTO: extended `AppConfig.Auth`, `application.properties`, `.env.example`, and `docker-compose.yml` with Zitadel Session API v2 settings (`ZITADEL_SERVICE_TOKEN`, `ZITADEL_ORG_ID`, Google/Apple IDP IDs, `APP_PUBLIC_URL`, `SESSION_LIFETIME_SECONDS`), defaulted `OIDC_ENABLED=false`, and added four capability booleans to `ConfigDTO` without exposing tokens or IDP IDs.
- Zitadel client (`ZitadelSessionClient` + `HttpZitadelSessionClient`): calls `/v2/sessions`, `/v2/users/{id}`, `/v2/users/human`, and `/v2/idp_intents` using `java.net.http.HttpClient` (10s timeouts, no redirects, strict HTTPS issuer/redirect validation allowing localhost/127.0.0.1 for tests).
- Session service & REST API (`ZitadelSessionService` + `AuthResource`): exposes `POST /api/auth/login`, `POST /api/auth/register`, `POST /api/auth/idp/start`, `GET /api/auth/idp/callback`, and `POST /api/auth/logout` with strict boundary validation, uniform `401` login failures, Apple missing-name fallback, no-auto-merge `account_exists` handling, constant-time `BAR_IDP_STATE` verification, per-IP sliding-window rate limiting (`20 / 5 min`), and a 30s SHA-256-keyed session validation cache evicted on logout.
- Auth mechanism (`ZitadelSessionHttpAuthenticationMechanism`): authenticates `BAR_SESSION` cookies on HTTP and `/ws/` upgrades in `zitadel` mode while staying passive in `dev` mode, and enforces CSRF (`X-Requested-With: bar-webapp` or same-origin `Origin`) on mutating cookie requests (403 `csrf_rejected`).

## Diagram
```mermaid
flowchart LR
  U[Browser] -->|/api/auth/login,register,idp| A[AuthResource]
  A --> S[ZitadelSessionService]
  S -->|HTTPS + PAT| Z[Zitadel v2 API]
  S -->|provision/load| D[(Local AppUser)]
  A -->|Set-Cookie BAR_SESSION| U
  U -->|Cookie + CSRF header| M[ZitadelSessionMechanism]
  M -->|30s SHA-256 cache| S
  M -->|SecurityIdentity| R[REST & /ws/devices]
```

## Assumptions
| Assumed | Why | If wrong / how to check |
|---|---|---|
| Register request JSON uses `{email, password, givenName, familyName, displayName?}` and login uses `{identifier, password}` | Matches Zitadel v2 human profile fields cleanly and gives Task 24B a single canonical contract | Adjust `AuthResource.RegisterRequest` / `LoginRequest` if frontend expects different field names |
| Rate-limit buckets are keyed per `action:remoteIp` (20 attempts / 5 min each for login and register) using `routing.request().remoteAddress().host()` | Prevents trivial `X-Forwarded-For` spoofing and keeps login/register budgets independent; reverse proxies should enable Quarkus proxy-address-forwarding | Change key or source in `ZitadelSessionService.checkAndRecordRateLimit` and `AuthResource.extractRemoteIp` |
| `POST /api/auth/logout` is `@PermitAll` with an explicit CSRF check when `BAR_SESSION` is present | Lets expired sessions still clear cookies (`204`) while blocking cross-site logout CSRF even with `quarkus.http.auth.proactive=false` | Inspect `AuthResource.logout` |
| Apple missing-name fallback splits email local-part on `[._-]+` or uses `"Mitglied"` for `familyName` and email local-part for `displayName` | Zitadel requires non-empty `givenName` and `familyName` on `POST /v2/users/human` | Adjust `ZitadelSessionService.resolveNameWithFallback` |
| Successful `GET /api/auth/idp/callback` redirects `303 See Other` to relative `/` (and errors to `/login?authError=<safeCode>`) | Relative `Location` avoids leaking internal container hostnames behind reverse proxies and lets the SPA route pending vs approved users via `/api/me` | Update `ZitadelSessionService.handleIdpCallback` if an absolute `APP_PUBLIC_URL` redirect is required |
| Deactivated users (`active=false`) are rejected at login/IDP callback and their Zitadel session is terminated | Matches `CurrentUserProvider.requireCurrentUser()` while allowing `pending` (`active=true`) users to log in and reach `/pending` | Adjust `ZitadelSessionService.login` and `handleIdpCallback` |

## Files & tests
- `src/main/java/bar/app/common/AppConfig.java` - Added Zitadel Session API v2 & cookie lifetime config properties.
- `src/main/java/bar/app/config/ConfigDTO.java`, `src/main/java/bar/app/config/ConfigResource.java` - Added 4 login capability booleans without leaking tokens or IDP IDs.
- `src/main/resources/application.properties`, `.env.example`, `docker-compose.yml` - Mapped new env vars and defaulted `OIDC_ENABLED=false`.
- `src/main/java/bar/app/security/ZitadelSessionClient.java`, `HttpZitadelSessionClient.java`, `ZitadelSessionService.java`, `ZitadelSessionHttpAuthenticationMechanism.java`, `AuthResource.java` - Implemented full Zitadel Session API v2 BFF auth stack.
- Tests: `src/test/java/bar/app/security/AuthRbacSecurityTest.java` (updated config assertions + secret non-leakage) and `src/test/java/bar/app/security/ZitadelSessionAuthTest.java` (in-memory `HttpServer` E2E + unit tests covering login, uniform 401, register/bootstrap/409, input validation, Google/Apple IDP start & callbacks, Apple fallback, `account_exists` no-merge, invalid state, 30s cache & logout eviction, rate limit 429, CSRF 403, WebSocket auth, SSRF checks, and zero secret leakage in logs/DTOs).
