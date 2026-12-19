# 06 — Frontend Migration: pnpm, Biome, Angular 21, Zard UI, Auth & Shell

## TL;DR
Migrated `src/main/webui` from npm/PrimeNG/Keycloak/Prettier to **pnpm@12.23.0 + Biome 2.6.11 + Angular 21 + Tailwind CSS v4 + Zard-compatible standalone UI components**. Implemented the Apple HIG Light/Dark design system, Zitadel PKCE (`oidc-client-ts`) and dev user switcher (`X-Dev-User-Id`) authentication flows, strict same-origin `/api/` auth interceptor, role/guest/auth guards, runtime-validated `SmarthomeService` WebSocket client, structured `LoggerService` with secret/PII redaction, 5s Undo `ToastService`, mobile frosted-glass bottom-tab shell, dedicated `/login`, `/auth/callback`, and `/pending` pages, and Wave 3 route stubs.

## Changes Summary

### Tooling & Cleanup
- Removed: `package-lock.json`, `.prettierrc`, `public/roles.json`, `public/silent-check-sso.html`, `src/app/features/strichliste/`, `src/app/layout/navbar/`, and legacy feature `.html`/`.css` files for `pending`, `dashboard`, and `admin`.
- Updated `package.json`: removed `primeng`, `@primeuix/themes`, `primeicons`, `keycloak-angular`, `keycloak-js`, `prettier`; set `"packageManager": "pnpm@12.23.0"`; added `lint`, `format`, and `typecheck` scripts.
- Installed runtime deps: `lucide-angular`, `oidc-client-ts`, `chart.js`, `chartjs-adapter-date-fns`, `date-fns`, `class-variance-authority`, `clsx`, `tailwind-merge`.
- Installed dev dep: `@biomejs/biome` (`2.6.11`).
- Updated `angular.json`: `"cli": { "packageManager": "pnpm" }`, removed `primeicons.css`.
- Added `pnpm-workspace.yaml` with `allowBuilds` for `@parcel/watcher`, `esbuild`, `lmdb`, and `msgpackr-extract` (required by pnpm 12).
- Added `biome.json` (Biome 2.6.11 schema, `preset: "recommended"`, Tailwind v4 directive parsing, `useIgnoreFile: false`, `complexity.useLiteralKeys: "off"` to satisfy TS `noPropertyAccessFromIndexSignature`, excludes `**/*.html`, `dist`, `.angular`, `node_modules`, `pnpm-lock.yaml`).

### Design System & Zard-Compatible UI Components
- `src/styles.css`: Tailwind v4 + `@custom-variant dark (&:where(.dark, .dark *));`, Apple HIG Light/Dark CSS custom properties, system font stack, `tabular-nums`, `glass-surface`, `hig-card`, `safe-top`/`safe-bottom`, `touch-target`, and `app-main-padding`.
- `src/index.html`: German locale, `viewport-fit=cover`, light/dark `theme-color`, single manifest link.
- `src/app/shared/utils/cn.ts` & `src/app/shared/components/`:
  - `button.component.ts` (`button[z-button], a[z-button]`)
  - `card.component.ts` (`z-card`)
  - `badge.component.ts` (`z-badge`)
  - `input.directive.ts` (`input[z-input], textarea[z-input]`)
  - `select.directive.ts` (`select[z-select]`)
  - `switch.component.ts` (`z-switch`)
  - `separator.component.ts` (`z-separator`)
  - `avatar.component.ts` (`z-avatar`)
  - `skeleton.component.ts` (`z-skeleton`)
  - `tabs.component.ts` (`z-tabs`)
  - `dialog.component.ts` (`z-dialog`)
  - `toast-container.component.ts` (`app-toast-container`)
  - `index.ts` barrel export

### Core Services (`src/app/core/`)
- `api.models.ts`: typed DTOs matching backend Java records (`AppConfigDto`, `AppRole`, `UserDto`, `DirectoryUserDto`, `DevUserDto`, `DeviceSnapshotDto`, `HeatingConfigPayload`, `WsCommandPayload`, `ApiErrorDto`) and runtime validators (`isAppConfigDto`, `isValidDeviceSnapshot`, `isApiErrorDto`, `isValidShutdownTime`).
- `logger.service.ts`: structured JSON logger with dev-only `debug` and secret/PII key redaction.
- `toast.service.ts`: signal-based queue capped at 4 items, default 5000ms auto-dismiss, `showUndo()` action support.
- `theme.service.ts`: `'system' | 'light' | 'dark'` stored in `localStorage`, reactive `matchMedia` listener toggling `.dark` on `<html>`.
- `auth.service.ts`: loads `/api/config`; supports `zitadel` PKCE (`oidc-client-ts`) and `dev` mode (`GET /api/dev/users`, `sessionStorage['bar_dev_user_id']`, `X-Dev-User-Id`); loads authoritative roles from `GET /api/me`; exposes role helpers (`hasRole`, `hasAnyRole`, `isPendingOnly`, `isKioskOnly`, `defaultRouteForCurrentUser`).
- `auth.interceptor.ts`: attaches `Authorization: Bearer <token>` or `X-Dev-User-Id` strictly for same-origin `/api/` URLs.
- `auth.guard.ts`: `authGuard`, `roleGuard(...roles)`, and `guestGuard`.
- `smarthome.service.ts`: connects `/ws/devices` for `member`/`smarthome`/`admin` using Quarkus `bearer-token-carrier` protocol (`zitadel`) or `?devUserId=` (`dev`); runtime validates snapshot JSON and bounds against backend `HeatingController`; surfaces error frames via `ToastService`; reconnects with exponential backoff; provides command methods (`toggle`, `setAuto`, `adjustTarget`, `setTarget`, `adjustTimer`, `setConfig`).
- `user.service.ts`: typed HTTP client for `/api/users/directory`, `/api/users`, `/api/users/:id/approve`, `/api/users/:id/roles`, and `/api/users/:id`.

### Shell, Pages & Routes
- `src/main.ts`: Angular 21 bootstrap with `provideHttpClient(withInterceptors([authInterceptor]))`, `provideAppInitializer` (Theme + Auth), single prod-only `provideServiceWorker`.
- `src/app/layout/app-shell.component.ts`: translucent top header (bar title, kiosk launch button, theme toggle, user avatar/menu with logout and dev switcher) + mobile frosted-glass bottom tab bar (`Bar`, `Trinken`, `Konto`, `Kasse` for `treasurer`/`admin`, `Admin` for `admin`).
- `src/app/app.ts` / `app.html` / `app.css`: hides shell on `/login`, `/auth/callback`, `/pending`, `/kiosk`; renders `<app-toast-container />` globally.
- `src/app/features/login/login.ts` (`/login`), `auth-callback.ts` (`/auth/callback`), `pending/pending.ts` (`/pending`).
- Clean Wave 3 stubs: `dashboard`, `history`, `drinks`, `kiosk`, `account`, `billing`, `admin`.
- `src/app/app.routes.ts`: wired all routes with `authGuard`, `roleGuard`, and `guestGuard`.

## Assumptions

| Assumption | Rationale | Impact if Wrong |
| --- | --- | --- |
| Implemented Zard-compatible Tailwind v4 standalone components locally in `src/app/shared/components/` instead of running `pnpm dlx @ngzard/ui@latest init -y` | Interactive permission prompt for `pnpm dlx @ngzard/ui@latest init -y` timed out waiting for user approval, and `@ngzard/ui@1.0.0-beta.31` reported deprecated status. | Wave 3 uses the provided local `z-*` components directly; swapping in upstream CLI templates later would only affect `src/app/shared/components/`. |
| Kept `lucide-angular@1.0.0` despite npm deprecation notice | Explicitly requested in task requirements and `peerDependencies` support Angular 13–21 cleanly. | If upgrading beyond Angular 21 later, migrate imports to `@lucide/angular`. |
| `DeviceSnapshotDto.type` is `'snapshot'` and temperature/humidity/battery/target/hysteresis/timer bounds match `HeatingController.java` | Verified directly against `DeviceService.java#buildSnapshotLocked` and `HeatingController.java` constants. | Any backend range expansion must be mirrored in `HEATING_BOUNDS` in `api.models.ts`. |
| `SmarthomeService` connects only for `member`, `smarthome`, and `admin` | Matches `@RolesAllowed({"member", "smarthome", "admin"})` on `DeviceWebSocket.onOpen`. | Pending or kiosk-only users intentionally do not open `/ws/devices`. |
| `biome.json` sets `useIgnoreFile: false` and disables `complexity.useLiteralKeys` | No `.gitignore` exists in `src/main/webui`, and `tsconfig.json` enforces `noPropertyAccessFromIndexSignature: true`. | Formatting and lint rules remain strict without conflicting with `tsc --noEmit`. |
| `pnpm-workspace.yaml` approves native build scripts for `@parcel/watcher`, `esbuild`, `lmdb`, and `msgpackr-extract` | Required by `pnpm@12.23.0` (`ERR_PNPM_IGNORED_BUILDS`) for Angular CLI/Vite tooling. | Needed for reproducible `pnpm install` in CI/dev. |
| Left `drinks.service.ts` and `billing.service.ts` uncreated | Explicitly excluded from this task scope (Wave 3). | None; Wave 3 adds those services cleanly. |

## Verification
- `pnpm exec biome check .` — passed (`Checked 59 files in 21ms. No fixes applied.`).
- `pnpm exec tsc --noEmit` — passed (exit 0).
- `pnpm exec ng test --watch=false` — passed (`5/5` test files, `21/21` tests: `auth.service.spec.ts`, `auth.interceptor.spec.ts`, `auth.guard.spec.ts`, `smarthome.service.spec.ts`, `toast.service.spec.ts`).
- `pnpm run build` — passed (`Initial total: 434.55 kB`, estimated transfer `110.03 kB`, zero warnings/errors).
