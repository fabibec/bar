# 10-spa-routing-and-kiosk-stand: Fix Quinoa SPA deep links and add member stand endpoint

**TL;DR:** Non-API `GET`/`HEAD` 404s now reroute to `/index.html` instead of returning JSON 404s, and `GET /api/balances/member/{userId}` returns a privacy-safe balance breakdown for Kiosk and member views.

## What changed
- Quinoa ignored prefixes: added `quarkus.quinoa.ignored-path-prefixes=/api,/ws,/q` in `application.properties`.
- SPA 404 routing: `GlobalExceptionMapper` now implements `ResteasyReactiveAsyncExceptionMapper<Throwable>` alongside `ExceptionMapper<Throwable>`, injects `@Context RoutingContext`, suspends RESTEasy Reactive before calling `routingContext.reroute("/index.html")` on non-API `GET`/`HEAD` `NotFoundException`s, and returns JSON `404` (`http_404`, `"Not Found"`) for `/api`, `/ws`, `/q`, non-`GET`/`HEAD`, or null `routingContext`.
- Member stand endpoint: added `GET /api/balances/member/{userId}` (`@RolesAllowed({"kiosk", "member", "treasurer", "admin"})`) returning `MemberStandDTO` with no `email`, `oidcSub`, `username`, or `roles`.
- Validation & math: rejects `userId <= 0` (`400 invalid_user_id`), missing user (`404 user_not_found`), inactive or non-drink-target user (`400 invalid_target_user`), and uses `Math.toIntExact`/`Math.addExact`/`Math.subtractExact`.
- Logging privacy: debug SPA reroute logs emit only `normalizedPath` (never query strings, keeping OAuth `code`/`state` out of logs).

## Diagram
```mermaid
flowchart LR
  R[NotFoundException] --> P{api/ws/q or non-GET/HEAD or null ctx?}
  P -- yes --> J[404 JSON http_404]
  P -- no --> S[suspend REST context] --> H[reroute /index.html]
```

## Assumptions
| Assumed | Why | If wrong / how to check |
|---|---|---|
| Reroute only `GET` and `HEAD` | Prevents turning unknown `POST`/`PUT`/`DELETE` calls into HTML responses | Adjust `isReroutableMethod()` in `GlobalExceptionMapper.java` |
| Use `normalizedPath()` with fallback to `request().path()` | Prevents `//api/...` or `/../api/...` from bypassing prefix guard while supporting minimal mocks | Inspect `resolveRequestPath()` in `GlobalExceptionMapper.java` |
| Suspend RESTEasy Reactive in `asyncResponse` before `reroute` | Without `ctx.suspend()`, `ResponseWriterHandler` ends the response with an empty 204/collision after `toResponse` returns `null` | Verify live HTTP `GET /kiosk` against packaged app |
| Cap `recentOpenEntries` at 15 and exclude net-zero `groupedOpenDrinks` | Matches spec (`LIMIT 15`, `HAVING SUM(quantity) <> 0`) | Update `RECENT_OPEN_ENTRIES_LIMIT` / query in `BalanceService.java` |
| Clamp open invoice `remainingCents` to `>= 0` | Matches `GREATEST(..., 0)` in `BalanceService.getBalanceForUser` so totals and line items agree | Check `fetchOpenInvoices` in `BalanceService.java` |
| `InvoiceLifecycleTest` expects `SMTP_ENABLED=false` | Repo `.env` sets `SMTP_ENABLED=true`, which Quarkus loads in `%test` causing `SENT` instead of `QUEUED` | Run tests with `-Dapp.mail.smtp-enabled=false` or configure `%test.app.mail.smtp-enabled=false` in a separate task |

## Files & tests
- `src/main/resources/application.properties` - added `quarkus.quinoa.ignored-path-prefixes=/api,/ws,/q`.
- `src/main/java/bar/app/common/GlobalExceptionMapper.java` - added `RoutingContext` SPA fallback for non-API `GET`/`HEAD` `NotFoundException`s.
- `src/main/java/bar/app/billing/MemberStandDTO.java` - new privacy-safe record DTO with `GroupedDrink`, `RecentOpenEntry`, `OpenInvoiceSummary`.
- `src/main/java/bar/app/billing/BalanceService.java` - added `getMemberStand(Long)` with validation, native SQL queries, exact math, and timestamp/date helpers.
- `src/main/java/bar/app/billing/BalanceResource.java` - added `GET /api/balances/member/{userId}`.
- Tests: `SpaRoutingExceptionMapperTest` (20 tests: API/ws/q 404s, path traversal, SPA GET/HEAD reroute, fallback path, POST 404, null ctx, AppException/401/403/405/500), `MemberStandTest` (5 `@QuarkusTest` tests: kiosk/member access, PII exclusion, clean member, 403 pending caller, 400/404 invalid targets & ids).
