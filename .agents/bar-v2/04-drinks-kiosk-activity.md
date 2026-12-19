# 04-drinks-kiosk-activity: Drink catalog, Strichliste entries, kiosk PIN, and activity log

**TL;DR:** Adds the drink catalog CRUD API, server-authoritative Strichliste drink entry API (with soft-delete undo), rate-limited kiosk PIN verification via native SQL, and role-filtered activity logging.

## What changed
- Added `ActivityLog` entity, `ActivityService` (`record` + role-filtered `list`), and `GET /api/activity` returning display names only (no emails or `oidc_sub`).
- Added `DrinkCategory` and `Drink` entities with `GET /api/catalog` (`includeInactive=true` honored for `admin` only) and admin-only category/drink CRUD.
- Added `DrinkEntry` entity and `/api/entries` (`POST`, `GET`, `DELETE`) enforcing DB-backed catalog pricing, custom entry bounds, role-based `source`, target user eligibility, note sanitization, and soft-delete rules (`409` if billed, 15 min actor grace window).
- Added `/api/kiosk/verify-pin` reading `bar_settings.kiosk_pin_hash` via native SQL (no `BarSettings` entity) with `KioskPinHasher.verify` and a 5-failure/5-minute sliding-window rate limiter (`429`).
- Malformed, out-of-range, price-tampered, and unauthorized inputs return typed `AppException` JSON errors and emit structured logs without PINs, hashes, or emails.

## Diagram
```mermaid
flowchart LR
  C[Client] --> E[POST /api/entries]
  E --> V{Validate input & target}
  V -- bad --> R[400/404 AppException]
  V -- ok --> D{drinkId set?}
  D -- yes --> DB[Load DB Drink price]
  D -- no --> CU[Use customLabel & customPriceCents]
  DB --> S[Save DrinkEntry + ActivityLog]
  CU --> S
```

## Assumptions
| Assumed | Why | If wrong / how to check |
|---|---|---|
| `member` + `kiosk` dual-role user receives `member` activity scope and may specify `APP` or `KIOSK` source | `member` is strictly broader than `kiosk`; prompt forces `KIOSK` only when caller lacks `member`/`admin` | Adjust precedence in `ActivityService.canView`/`list` and `DrinkEntryValidation.resolveSource` |
| Activity `category` filter returns `[]` (not `403`) when outside caller's role scope | Avoids leaking whether restricted categories exist while honoring role filtering | Return `403` in `ActivityService.list` if preferred |
| `DELETE /api/catalog/drinks/{id}` returns `200` with `{ deleted, deactivated, drink }` | Gives callers explicit feedback whether a referenced drink was deactivated or removed | Switch to `204` in `CatalogResource.deleteDrink` if frontend expects empty body |
| 5th failed kiosk PIN attempt returns `429` immediately (attempts 1-4 return `200` with `attemptsRemaining` 4-1) | Matches "once >= 5 failures -> 429" and prevents extra guess | Change threshold check in `KioskPinService.verifyPin` if 5th should return `200` with `0` |
| `sortOrder` clamped to `-10_000..10_000`, `activity.action` <= 64, `activity.summary` <= 500, `activity.metadataJson` <= 4000 | Bounds not specified; prevents unbounded payload storage | Update constants in `CatalogValidation` and `ActivityService` |
| Category name uniqueness checked case-insensitively (`LOWER(name)`) | Prevents confusing duplicate categories like `Bier` / `bier` | Remove `LOWER()` in `CatalogService.assertUniqueCategoryName` |
| Note exceeding 200 chars after stripping control chars returns `400` rather than silently truncating | Matches strict zero-trust boundary convention in `UserValidation` | Truncate in `DrinkEntryValidation.sanitizeNote` if silent trim is desired |
| Client IP for PIN rate limiter uses `RoutingContext.request().remoteAddress().host()` (fallback `"unknown"`) | Avoids spoofing via untrusted `X-Forwarded-For` headers | Configure trusted proxy header handling in Quarkus if behind reverse proxy |

## Files & tests
- `src/main/java/bar/app/activity/{entity,dto,service,api}/**` - `ActivityLog`, `ActivityCategory`, `ActivitySource`, `ActivityLogDTO`, `ActivityService`, `ActivityResource`.
- `src/main/java/bar/app/drinks/{entity,dto,service,api}/**` - `DrinkCategory`, `Drink`, `DrinkEntry`, catalog/entry DTOs, validation, services, `CatalogResource`, `DrinkEntryResource`.
- `src/main/java/bar/app/kiosk/{dto,service,api}/**` - `VerifyPinRequest`, `VerifyPinResponse`, `PinRateLimiter`, `KioskPinService`, `KioskResource`.
- Tests: `ActivityServiceTest` (12), `CatalogValidationAndServiceTest` (26), `DrinkEntryValidationAndRulesTest` (18), `KioskPinServiceTest` (5) covering validation, tampering, RBAC, grace window, rate limiting, and redaction.
