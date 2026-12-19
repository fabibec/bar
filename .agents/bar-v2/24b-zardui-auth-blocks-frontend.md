# 24b-zardui-auth-blocks-frontend: Cookie Session API v2 Auth & ZardUI Auth Block UI

**TL;DR:** Replaced browser OIDC redirect auth with cookie-based BFF Session API v2 endpoints (`HttpOnly` cookies + CSRF guard header) and built a ZardUI Authentication Block login/registration UI supporting Email/Password, Apple, and Google.

## What changed
- `AppConfigDto` & `isAppConfigDto`: added optional boolean capability flags (`passwordLoginEnabled`, `registrationEnabled`, `googleLoginEnabled`, `appleLoginEnabled`) plus strict `isUserDto` / `isIdpStartResponse` boundary parsers.
- `AuthService`: removed `oidc-client-ts` browser redirect flow; added cookie-backed `loginWithPassword`, `register`, `startIdpLogin` (strict `https:` / localhost URL validation), `logout`, silent `401` handling on `/api/me` init, and capability signals while keeping dev-mode switching intact.
- `authInterceptor`: sets `withCredentials: true` and `X-Requested-With: bar-webapp` on all same-origin `/api/` requests (plus `X-Dev-User-Id` in dev mode) without leaking headers or credentials to external hosts.
- `SmarthomeService`: connects directly to `/ws/devices` in `zitadel` mode via automatic browser cookie upgrade without bearer subprotocols; `AuthCallbackComponent` cleanly redirects authenticated users or falls back to `/login`.
- `LoginComponent`: ZardUI Authentication Block card (`max-w-[420px]`) with `Anmelden` / `Registrieren` tabs, Apple & Google buttons, password visibility toggles, `?authError` mapping, client validation, and a `Dev-Konten` | `Anmelden` | `Registrieren` preview tab bar in dev mode.

## Diagram
```mermaid
flowchart LR
  UI[LoginComponent] -->|POST /api/auth/login or register| BFF[Backend BFF]
  UI -->|POST /api/auth/idp/start| BFF
  BFF -->|Set-Cookie HttpOnly BAR_SESSION| Cookie[(Browser Cookie)]
  BFF -->|authUrl| Guard{parseSafeRedirectUrl}
  Guard -- valid https --> IDP[Apple / Google]
  Guard -- unsafe --> Err[Show German alert]
  Cookie -->|Auto on /api/* & /ws/devices| App[Authenticated App]
```

## Assumptions
| Assumed | Why | If wrong / how to check |
|---|---|---|
| Backend error payloads expose `{ code, message }` or `{ message }` | Matches existing `ApiErrorDto` and `ErrorResponse` contracts | Adjust `extractBackendErrorMessage` in `auth.service.ts` |
| Minimum password length for client-side registration validation is 8 characters | Matches task spec ("min 8 Zeichen") and standard Zitadel policy | Update `MIN_PASSWORD_LENGTH` in `login.ts` and `auth.service.ts` |
| `oidc-client-ts` remains in `package.json` (unused) to avoid lockfile churn | Task scope restricts edits to listed `src/` files only | Remove via `pnpm remove oidc-client-ts` in a dedicated cleanup commit |
| External redirects use an injectable `EXTERNAL_NAVIGATOR` token wrapping `window.location.assign` | Enables deterministic unit testing of `startIdpLogin` under jsdom without navigation errors | Inline `window.location.assign` if token abstraction is not desired |

## Files & tests
- `src/app/core/api.models.ts` — optional auth flags on `AppConfigDto`, auth DTOs, and runtime guards (`isAppConfigDto`, `isUserDto`, `isIdpStartResponse`).
- `src/app/core/auth.service.ts` — cookie-based BFF auth methods, capability signals, safe redirect parser, and silent `401` init.
- `src/app/core/auth.interceptor.ts` — `X-Requested-With: bar-webapp` and `withCredentials: true` for same-origin `/api/` calls.
- `src/app/core/smarthome.service.ts` — cookie-authenticated `/ws/devices` connection in `zitadel` mode.
- `src/app/features/login/login.ts` & `auth-callback.ts` — ZardUI Authentication Block UI and clean callback redirect.
- Tests: `auth.service.spec.ts` (16), `auth.interceptor.spec.ts` (4), `smarthome.service.spec.ts` (6), `login.spec.ts` (9) covering happy paths, invalid/malicious URLs, `401`/`409` handling, validation, and dev-mode preview.
