# 03-zitadel-auth-roles: Zitadel OIDC, local RBAC & dev user switcher

**TL;DR:** Replaced Keycloak configuration with Zitadel OIDC backed by local PostgreSQL user/role management (`pending`, `member`, `smarthome`, `treasurer`, `kiosk`, `admin`), a runtime-gated dev user switcher (`X-Dev-User-Id` + WS `devUserId`), and strict REST boundaries for config, profile, directory, and admin role management.

## What changed
- Replaced Keycloak and MQTT entries in `application.properties` with Quarkus 4 Zitadel OIDC, dev/test toggles, Shelly, mailer, WebSocket subprotocols, Quinoa (`pnpm`), and JSON logging.
- Added `Role` enum, `AppUser` entity matching `V2.0.0__Bar_Core_Schema.sql`, `UserValidation`, `UserService`, and split DTOs (`UserDTO`, `DirectoryUserDTO` without PII/roles, `DevUserDTO`).
- Added `ZitadelClaimsExtractor`, `LocalRoleIdentityAugmentor` (auto-provisions unknown users as `pending` or bootstrap `admin`, replaces JWT roles strictly with DB roles, clears roles for inactive users), `DevHttpAuthenticationMechanism`, `DevUserSeeder`, and `CurrentUserProvider`.
- Added `/api/config` (`@PermitAll`, public fields only), `/api/me` (`@Authenticated`), `/api/dev/users` (returns `404` outside `dev` mode), and `/api/users` endpoints with role checks and last-admin protection (`409 conflict`).
- Bad/missing inputs (unknown/injection roles, malformed hex colors, invalid `X-Dev-User-Id`, blank/control-char names, invalid emails, oversized role lists) fail with typed `AppException` (`400`/`409`) without logging tokens, emails, or `oidc_sub`.

## Diagram
```mermaid
flowchart LR
  Req[HTTP / WS Request] --> Mode{app.auth.mode}
  Mode -- dev --> Dev[X-Dev-User-Id / ws devUserId]
  Mode -- zitadel --> Oidc[Zitadel JWT]
  Dev --> Parse{Positive Long?}
  Parse -- no --> Anon[Anonymous + WARN code]
  Parse -- yes --> Db[Load AppUser]
  Oidc --> Aug[Find or Provision DB User]
  Aug --> Db
  Db --> Active{active?}
  Active -- yes --> Roles[DB Roles + appUserId]
  Active -- no --> Empty[0 Roles -> 403]
```

## Assumptions
| Assumed | Why | If wrong / how to check |
|---|---|---|
| `Role.fromString` rejects leading/trailing whitespace and accepts case-insensitive exact names up to 32 chars | Blocks newline/padding injection while allowing `MEMBER` or `member` | Adjust `Role.java` if whitespace trimming is desired |
| Malformed `X-Dev-User-Id` leaves request anonymous (401 on protected routes) and logs only error code | Matches handoff requirement so 401 tests keep working and avoids crashing `@PermitAll` routes | Throw `AuthenticationFailedException` in `DevHttpAuthenticationMechanism` to return 400 directly |
| `devUserId` query param is only accepted on paths starting with `/ws/` | Limits URL-based identity switching to WebSocket upgrades in dev mode | Narrow to `/ws/devices` if stricter scoping is needed |
| `DevHttpAuthenticationMechanism` and `LocalRoleIdentityAugmentor` check `app.auth.mode` at runtime | Allows switching `APP_AUTH_MODE` via env var without rebuilding | Switch to `@IfBuildProperty` only if mode is fixed at build time |
| `DisplayName` max 80 chars, `email` max 254 chars, max 16 roles per request | Reasonable bounds to prevent oversized inputs and log/control-char injection | Tune constants in `UserValidation.java` |
| Bootstrap admin email is matched case-insensitively after trimming; non-JWT principals bypass `LocalRoleIdentityAugmentor` | Handles whitespace/case variance and keeps `@TestSecurity` annotations working | Restrict principal check in `LocalRoleIdentityAugmentor` if non-JWT mechanisms are added |
| `AppUser` auto-provisioning assumes low initial concurrency per `oidc_sub` | Standard lookup-then-insert inside `@Transactional` without extra retry loop | Add `ON CONFLICT` / retry wrapper if parallel first logins hit unique constraint errors |
| `quarkus.mailer.*` defaults added for non-dev profiles (`SMTP_HOST:localhost`, `SMTP_PORT:587`) | Keeps prod mailer config env-driven alongside `app.mail.*` | Adjust defaults in `application.properties` |

## Files & tests
- `src/main/resources/application.properties` - Clean Quarkus 4 config (Zitadel OIDC, dev/test mode, Shelly, mailer, WS, Quinoa, JSON logs).
- `src/main/java/bar/app/config/{ConfigDTO,ConfigResource}.java` - Public `GET /api/config` endpoint with zero secrets.
- `src/main/java/bar/app/user/entity/{Role,AppUser,UserDTO,DirectoryUserDTO,DevUserDTO,ApproveUserRequest,UpdateRolesRequest,UpdateUserRequest,UserValidation}.java` - Role parser, entity, DTOs, and strict input validators.
- `src/main/java/bar/app/user/service/UserService.java` - Transactional user CRUD, directory filtering, OIDC provisioning, and last-admin guards.
- `src/main/java/bar/app/user/boundary/{MeResource,DevUsersResource,UserResourceBoundary}.java` - REST endpoints for self profile, dev switcher, directory, and admin management.
- `src/main/java/bar/app/security/{ZitadelClaimsExtractor,LocalRoleIdentityAugmentor,DevHttpAuthenticationMechanism,DevUserSeeder,CurrentUserProvider}.java` - Claims extraction, role augmentation, dev auth mechanism, startup seeding, and current-user lookup.
- Tests: `RoleAndUserValidationTest` (47 cases: valid/invalid/SQLi/XSS roles, role list bounds, hex colors, positive IDs, display name/email validation, Zitadel claim extraction, `DirectoryUserDTO` field safety) and `AuthRbacSecurityTest` (15 cases: pending vs bootstrap admin provisioning, DB role replacement, inactive user zero roles, last-admin protection, `pending` stripping, `/api/dev/users` 404 in `zitadel` mode, `/api/config` public fields, dev identity active/inactive, directory role exclusions).
