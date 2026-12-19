# 05-invoices-email

## Summary
Implemented balances, transactional invoice runs (with advisory-lock serialization and row locking to prevent double-billing), partial/full payments with auto-paid/reopen transitions, invoice voiding (Storno), German Apple-style HTML + plain-text invoicing emails via Quarkus Mailer with dev outbox persistence, and the Bar Settings API including Kiosk PIN hashing.

All `drink_entry` and `activity_log` access uses native SQL via `EntityManager.createNativeQuery` to avoid Hibernate entity collisions with parallel drink/activity tasks.

## Files Created
- **Pure utilities & shared writer**
  - `src/main/java/bar/app/billing/MoneyUtils.java`: integer-cent German EUR formatting (`formatEur`), overflow-safe `safeSumCents` (`Math.addExact`), strict PayPal.me URL builder/validator (`buildPaypalUrl`, `isValidPaypalTemplate`), HTML escaping (`escapeHtml`), CRLF/control-char header sanitization (`sanitizeHeader`), strict email validation (`isValidEmail`).
  - `src/main/java/bar/app/billing/ActivityLogWriter.java`: native-SQL helper inserting `activity_log` rows without owning a JPA entity.
- **Billing entities & DTOs**
  - `src/main/java/bar/app/billing/Invoice.java` (`invoice`)
  - `src/main/java/bar/app/billing/Payment.java` (`payment`)
  - `src/main/java/bar/app/billing/EmailOutbox.java` (`email_outbox`)
  - `src/main/java/bar/app/billing/BalanceDTO.java`
  - `src/main/java/bar/app/billing/InvoiceRunRequest.java`
  - `src/main/java/bar/app/billing/InvoiceRunResultDTO.java`
  - `src/main/java/bar/app/billing/InvoiceSummaryDTO.java`
  - `src/main/java/bar/app/billing/InvoiceLineItemDTO.java`
  - `src/main/java/bar/app/billing/InvoiceEntryDTO.java`
  - `src/main/java/bar/app/billing/PaymentDTO.java`
  - `src/main/java/bar/app/billing/InvoiceDetailDTO.java`
  - `src/main/java/bar/app/billing/RecordPaymentRequest.java`
  - `src/main/java/bar/app/billing/EmailOutboxDTO.java`
- **Billing services, renderer & resources**
  - `src/main/java/bar/app/billing/InvoiceEmailRenderer.java`: escaped German HTML + plain-text invoice renderer with conditional PayPal button and IBAN/Verwendungszweck block.
  - `src/main/java/bar/app/billing/BalanceService.java`
  - `src/main/java/bar/app/billing/BalanceResource.java` (`/api/balances`, `/api/balances/me`)
  - `src/main/java/bar/app/billing/InvoiceService.java`
  - `src/main/java/bar/app/billing/InvoiceResource.java` (`/api/invoices/**`)
  - `src/main/java/bar/app/billing/OutboxResource.java` (`/api/outbox`)
- **Settings module**
  - `src/main/java/bar/app/settings/BarSettings.java` (`bar_settings`, singleton `id = 1`)
  - `src/main/java/bar/app/settings/BarSettingsDTO.java` (exposes `kioskPinConfigured`, never `kioskPinHash`)
  - `src/main/java/bar/app/settings/UpdateBarSettingsRequest.java`
  - `src/main/java/bar/app/settings/BarSettingsService.java`
  - `src/main/java/bar/app/settings/BarSettingsResource.java` (`/api/settings`)
- **Tests**
  - `src/test/java/bar/app/billing/MoneyAndInvoicePropertyTest.java` (jqwik property + example tests)
  - `src/test/java/bar/app/billing/InvoiceLifecycleTest.java` (`@QuarkusTest` integration test on TimescaleDB Dev Service)

## Key Endpoint Shapes
- `POST /api/invoices/run` -> `InvoiceRunResultDTO { invoices, createdCount, totalCents }`
- `GET /api/invoices?status=&userId=` -> `List<InvoiceSummaryDTO>` (members strictly scoped to own `userId`; querying another user returns `403`)
- `GET /api/invoices/{id}` -> `InvoiceDetailDTO` (lineItems, entries, payments, paidCents, remainingCents, paypalUrl, iban, accountHolder)
- `POST /api/invoices/{id}/payments` -> `InvoiceDetailDTO` (auto-transitions to `PAID` when `remainingCents == 0`)
- `DELETE /api/invoices/{id}/payments/{paymentId}` -> `InvoiceDetailDTO` (reopens `PAID` -> `OPEN`)
- `POST /api/invoices/{id}/void` -> `InvoiceDetailDTO` (`409` if already `VOID` or has payments; unlinks `drink_entry.invoice_id`)
- `POST /api/invoices/{id}/send-email` -> `EmailOutboxDTO` (`QUEUED` when `app.mail.smtp-enabled=false`, `SENT`/`FAILED` when enabled)
- `GET /api/outbox?limit=50` -> `List<EmailOutboxDTO>` (`limit` clamped to `1..100`)
- `GET /api/balances/me`, `GET /api/balances` -> `BalanceDTO` / `List<BalanceDTO>`
- `GET /api/settings`, `PUT /api/settings` -> `BarSettingsDTO`

## Verification
- `./mvnw spotless:apply -DspotlessFiles=".*bar/app/(billing|settings)/.*"` -> `BUILD SUCCESS` (7 files formatted, 21 already clean)
- `./mvnw spotless:check -DspotlessFiles=".*bar/app/(billing|settings)/.*"` -> `BUILD SUCCESS` (28 files clean)
- `./mvnw test -Dtest="bar.app.billing.**"` -> `BUILD SUCCESS` (`Tests run: 14, Failures: 0, Errors: 0, Skipped: 0`; 13 jqwik tests + 1 full `@QuarkusTest` lifecycle test against TimescaleDB)

Note: During first test run, body-less `POST /api/invoices/{id}/send-email` returned `415` due to class-level `@Consumes(MediaType.APPLICATION_JSON)`. Moved `@Consumes` to `runInvoices` and `recordPayment` only; all tests now pass.

## Assumptions
| Area | Assumption | Rationale |
| --- | --- | --- |
| Balance calculation | `openInvoicesCents` subtracts recorded payments on `OPEN` invoices (`GREATEST(total_cents - paid_cents, 0)`) | Reflects true remaining debt after partial payments instead of overcounting settled portions. |
| Invoice numbering concurrency | `pg_advisory_xact_lock(20260401)` serializes `POST /api/invoices/run` | Prevents both invoice number collisions (`BAR-YYYY-NNNN`) and double-billing under concurrent runs. |
| Invoice run response | Returns `InvoiceRunResultDTO { invoices, createdCount, totalCents }` | Provides created invoices alongside summary totals in a single response object. |
| Payment/void responses | `recordPayment`, `deletePayment`, and `voidInvoice` return updated `InvoiceDetailDTO` | Gives clients updated invoice status, remaining balance, and payment list in one round-trip. |
| Email failures | SMTP `RuntimeException` persists `email_outbox` with `status='FAILED'` and truncated sanitized `error_message` instead of rolling back | Preserves the invoice and records the delivery failure cleanly without exposing recipient emails in logs. |
| PayPal placeholder handling | Replaces `{amount}` with `%d.%02d` and `{invoice}`/`{note}` with URL-encoded header-sanitized invoice number; if no `{amount}`, appends `/<amount>EUR` | Supports both bare `https://paypal.me/<handle>` and parameterized templates while rejecting non-PayPal hosts, `http://`, `javascript:`, CRLF, ports, userinfo, and dot segments. |
| Date/timezone for invoice runs | Uses `LocalDate.now(ZoneOffset.UTC)` for year prefix and `due_date` computation | Deterministic regardless of container OS timezone. |
| Empty `POST /api/invoices/run` vs `send-email`/`void` | `@Consumes(APPLICATION_JSON)` is scoped only to `runInvoices` and `recordPayment` | Allows body-less `POST` calls to `void` and `send-email` without requiring a `Content-Type` header. |
| `BarSettings` singleton fallback | Returns default in-memory `BarSettings` on read if row `id=1` is absent, and creates `id=1` on `PUT` | Safe even if starter seed migration were skipped in an isolated environment. |
