# Change Note: 09-ui-billing-admin

## TL;DR
Implemented the self-contained `BillingService` (pure integer-cent Euro helpers, strict PayPal.me URL guard, Kiosk PIN validation, and typed HTTP calls) along with the three Wave 3 views: **Mein Konto (`/account`)**, **Abrechnung (`/billing`)**, and **Admin (`/admin`)**, plus Vitest unit tests for all four modules. Zero cross-dependency on parallel Task 08 (`drinks.service.ts`).

## Files Changed
- `src/main/webui/src/app/core/billing.service.ts` — Pure helpers (`formatEur`, `parseEurToCents`, `centsToInputString`, `isSafePaypalUrl`, `isValidKioskPin`, `isValidHexColor`, date formatters, error extractor) and typed HTTP methods for balances, invoices, payments, outbox, settings, catalog, heating defaults, activity log, and open user entries.
- `src/main/webui/src/app/core/billing.service.spec.ts` — Unit tests for currency formatting/parsing, PayPal URL safety, Kiosk PIN validation, and HTTP endpoints.
- `src/main/webui/src/app/features/account/account.ts` — Apple Wallet-style balance hero card (`Gesamt offen`, split into open entries and open invoices), invoice list, invoice detail modal with itemized lines, recorded payments, safe `https://paypal.me/` / `https://www.paypal.me/` link rendering, IBAN copy action, and recent unbilled entries.
- `src/main/webui/src/app/features/account/account.spec.ts` — Tests balance rendering, safe PayPal link rendering, and rejection of unsafe URL schemes.
- `src/main/webui/src/app/features/billing/billing.ts` — Segmented tabs (`Salden`, `Rechnungen`, `Postfach`), confirmation dialog for `POST /api/invoices/run`, status filters, invoice detail modal with inline partial-payment validation (`0 < amount <= remaining`), payment deletion, email sending/resending, voiding guard when payments exist, and sandboxed `<iframe sandbox="" [attr.srcdoc]="email.htmlBody">` outbox preview without `bypassSecurityTrustHtml`.
- `src/main/webui/src/app/features/billing/billing.spec.ts` — Tests invoice run flow, overpayment rejection without API call, and sandboxed iframe preview.
- `src/main/webui/src/app/features/admin/admin.ts` — Segmented tabs (`Nutzer`, `Getränke`, `Einstellungen`, `Protokoll`) with pending user approval cards, role pill toggles, active switches, category/drink catalog CRUD with Euro-to-cents conversion, bar/email/PayPal/IBAN/due-days settings, write-only Kiosk Exit PIN setter/clearer (`4–8` digits), heating defaults, and filterable audit log.
- `src/main/webui/src/app/features/admin/admin.spec.ts` — Tests user approval, role toggle, Euro-to-cents drink creation, and Kiosk PIN format validation.

## Security Notes
- PayPal.me links are strictly validated against `https://paypal.me/` and `https://www.paypal.me/` with no credentials, custom ports, whitespace, backslashes, control characters, or dot segments before rendering.
- Email HTML previews render exclusively inside `<iframe sandbox="" [attr.srcdoc]="email.htmlBody">` (with Angular's built-in HTML sanitization also active) and never use `bypassSecurityTrustHtml`.
- Kiosk PIN is write-only (`kioskPinConfigured` boolean badge only; hash is never displayed or stored in client state).
- All monetary calculations and inputs use integer cents (`parseEurToCents` rejects zero, negative, NaN, malformed, and out-of-range values).
- Zero `console.log` calls; structured `LoggerService` used for error diagnostics.

## Assumptions
| Assumption | Rationale | Verified |
| --- | --- | --- |
| `GET /api/users` is accessible to both `treasurer` and `admin` roles | Needed in `/billing` (`Salden` tab) to enrich `BalanceDTO` rows with member display names and avatar colors | Yes (`UserResourceBoundary.java` `@RolesAllowed({"admin", "treasurer"})`) |
| `GET /api/entries?userId={id}&onlyOpen=true&limit=20` returns the user's open unbilled drinks | Avoids cross-dependency on parallel Task 08's `drinks.service.ts` | Yes (`DrinkEntryResource.java`) |
| Drink prices are capped at `1000,00 €` (`100_000` cents) | Matches backend `CatalogValidation.MAX_PRICE_CENTS` | Yes (`CatalogValidation.java`) |
| Invoice payment methods are free-text strings up to 32 chars (`PayPal`, `Überweisung`, `Bar`) | Backend accepts `1..32` chars sanitized string | Yes (`InvoiceService.java`) |
| Category color requires a 6-digit hex code (`#RRGGBB`) | Matches backend `HEX_COLOR_PATTERN` validation | Yes (`CatalogValidation.java`) |
| Kiosk PIN requires 4–8 ASCII digits | Matches backend `KioskPinHasher.PIN_PATTERN` | Yes (`KioskPinHasher.java`) |
| `invoiceDueDays` must be between `1` and `90` | Matches backend `BarSettingsService` bounds | Yes (`BarSettingsService.java`) |
| Heating defaults reuse existing `/api/heating` `PUT` endpoint with `targetTemperature`, `hysteresisC`, and `shutdownTime` | Avoids cross-dependency and matches `HeatingResource.java` | Yes (`HeatingResource.java`, `HeatingRequests.java`) |

## Verification Results
- `pnpm exec biome check src/app/core/billing.service.ts src/app/core/billing.service.spec.ts src/app/features/account src/app/features/billing src/app/features/admin`: PASSED (8 files checked, 0 errors).
- `pnpm exec tsc --noEmit`: PASSED (0 errors).
- `pnpm exec ng test --watch=false --include="src/app/core/billing.service.spec.ts" --include="src/app/features/{account,billing,admin}/*.spec.ts"`: PASSED (4/4 test files, 20/20 tests).
- `pnpm exec ng build`: PASSED (production bundle built cleanly in 5.3s).
