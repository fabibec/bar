# 17-email-template: Refined midnight-navy HTML invoice email template

**TL;DR:** `InvoiceEmailRenderer` now renders an email-client-safe midnight-navy (`#0f224a`) invoice card with preheader preview, paid/due status pills, structured line-item and transfer tables, and stricter URL and control-character sanitization.

## What changed
- Layout & header -> replaced flat white card and `#007aff` accents with a `#f4f4f5` table canvas (`max-width: 580px`), `#ffffff` rounded card (`16px`), `#0f224a` header with `#f59e0b` accent dot, hidden inbox preheader snippet, and right-aligned `Fällig bis` or green `Bezahlt` pill.
- Body & tables -> added `OFFENER BETRAG` / `STATUS: BEZAHLT` hero summary box (`32px`, `tabular-nums`), `POSITIONEN` header (`Getränk`, `Menge`, `Betrag`), `#16a34a` `Bereits bezahlt` row, `#0f224a` left-accent note callout, `#0f224a` pill PayPal CTA with clickable URL fallback, and `#fafafa` `ÜBERWEISUNG` 2-column table with monospace IBAN and bold reference.
- Paid state -> when `remainingCents <= 0`, renders green `Bezahlt` pill, `STATUS: BEZAHLT` hero with paid subtitle, `"Status: Bezahlt"` in plain text, and omits PayPal CTA even if a URL is passed.
- Input hardening -> normalizes `\r\n`/`\r` and strips control chars and NUL bytes across multiline fields and drink labels, HTML-escapes all dynamic values, and validates PayPal links at the renderer boundary (HTTPS on `paypal.me`/`www.paypal.me` only, no control chars or whitespace).

## Assumptions
| Assumed | Why | If wrong / how to check |
|---|---|---|
| Renderer restricts `paypalUrl` to `https://paypal.me/` or `https://www.paypal.me/` with no port, userinfo, whitespace, or control chars | Matches `MoneyUtils.buildPaypalUrl` and enforces defense-in-depth against `javascript:` or header injection if `render(...)` is called directly | Relax host check in `sanitizePaypalUrl` in `InvoiceEmailRenderer.java` |
| `remainingCents <= 0` is treated as fully paid | Matches invoice lifecycle invariant (`0` remaining = paid) and avoids rendering a PayPal button on settled or overpaid invoices | Change `<= 0` to `== 0` in `InvoiceEmailRenderer.render` |
| Bank transfer card (`ÜBERWEISUNG`) remains visible on paid invoices when IBAN/account holder is configured | Matches handoff condition (`!iban.isEmpty() || !accountHolder.isEmpty()`) and keeps payment reference details on the receipt | Guard the block with `!paid && (!iban.isEmpty() || !accountHolder.isEmpty())` in `InvoiceEmailRenderer.java` |
| Plain-text fallback shows `Status: Bezahlt` instead of `Fällig bis:` when paid | Keeps text and HTML semantics consistent for settled invoices | Restore unconditional `Fällig bis:` line in `InvoiceEmailRenderer.buildText` |

## Files & tests
- `src/main/java/bar/app/billing/InvoiceEmailRenderer.java` - Redesigned HTML template, paid-state handling in HTML/text, multiline/label/PayPal URL sanitization.
- `src/test/java/bar/app/billing/InvoiceEmailRendererTest.java` - 6 unit tests covering full unpaid invoice, partial payment, paid state, missing optional fields, XSS/header injection across all dynamic fields, and zero-script / explicit-PayPal-only external URL enforcement.
- Verification: `spotless:check`, `./mvnw test -Dtest="bar.app.billing.**"` (26/26 passed, including `InvoiceLifecycleTest`), and `semgrep --config p/java --error` (0 findings).
