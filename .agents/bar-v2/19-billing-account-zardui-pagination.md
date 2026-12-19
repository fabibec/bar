# 19-billing-account-zardui-pagination: Billing & Account ZardUI, Pagination, and Outbox Preview Fix

**TL;DR:** Fixed the broken outbox HTML email preview by assigning `srcdoc` via a `viewChild` effect on a strictly sandboxed `<iframe sandbox="">` with a `Vorschau` / `Nur Text` toggle, and migrated `/billing` and `/account` to ZardUI cards, tables, alerts, empty states, and pagination.

## What changed
- Outbox preview in `/billing`: `[attr.srcdoc]` (stripped by Angular's HTML sanitizer) -> `viewChild` + `effect()` writing `iframe.srcdoc` inside `<iframe sandbox="">` with zero sanitizer warnings, plus `z-tabs` toggle between `Vorschau` (`'html'`, default) and `Nur Text` (`'text'`), resetting to `Vorschau` on each opened email.
- `/billing` UI & pagination: adopted `z-card` (with header/title/description/content), `z-table`, `z-alert`, `z-empty`, and `z-pagination` across Salden (10/page, resets on search), Rechnungen (10/page, resets on filter), and Postfach (10/page); replaced `text-white` on active filter pills with `text-[var(--accent-foreground)]`.
- `/account` UI & pagination: migrated `Gesamt offen` to a flat monochrome `z-card` with two inset tiles (`Offene Strichliste`, `Offene Rechnungen`), wrapped `Meine Rechnungen` (6/page) and `Offene Strichliste` (8/page) in ZardUI cards + tables + `z-empty` + `z-pagination`, and adopted `z-alert`.
- Dialog scroll hygiene: removed redundant `max-h-[...]` / `overflow-y-auto` classes from `<z-dialog>` hosts in both pages so `ZDialogComponent` handles scrolling cleanly without double scrollbars.

## Diagram
```mermaid
flowchart LR
  A[Click outbox email] --> B[Reset mode to html + open dialog]
  B --> C{Preview tab}
  C -- Vorschau --> D["effect(): set iframe.srcdoc on sandbox=''"]
  C -- Nur Text --> E[Render plain textBody in pre]
```

## Assumptions
| Assumed | Why | If wrong / how to check |
|---|---|---|
| Empty `<iframe sandbox="">` with imperative `iframe.srcdoc` assignment is sufficient for untrusted email HTML | Blocks scripts, forms, popups, and same-origin access at the browser level without stripping email CSS; passed Semgrep `p/typescript` with 0 findings | Switch to `Blob` + `URL.createObjectURL` assigned to `iframe.src` in `BillingComponent` constructor effect |
| `slicePage()` clamps out-of-range page numbers independently of `ZPaginationComponent` | Prevents empty intermediate render frames if a reload shrinks the total item count | Adjust helper in `billing.ts` / `account.ts` |
| Responsive tables hide secondary columns (`Strichliste`, `Rechnungen`, `Mitglied`, `Datum`) on `< sm` viewports and inline those details under the primary column | Keeps tables readable on narrow phones without cramped horizontal scrolling | Adjust `hidden sm:table-cell` / `sm:hidden` classes in `billing.ts` and `account.ts` |
| `/account` continues fetching up to 20 open entries via `listMyEntries(userId)` | Keeps existing API contract and existing test expectations unchanged; pagination slices those entries 8 per page | Increase limit parameter in `BillingService.listMyEntries` if more than 20 open entries need client-side paging |

## Files & tests
- `src/main/webui/src/app/features/billing/billing.ts` - Fixed sandboxed outbox HTML preview + `Vorschau`/`Nur Text` tabs, full ZardUI adoption, and 3-tab pagination.
- `src/main/webui/src/app/features/account/account.ts` - Full ZardUI adoption (flat balance card, tables, alerts, empty states) and pagination for invoices and open entries.
- `src/main/webui/src/app/features/billing/billing.spec.ts` - Added/updated tests for sanitizer-free sandboxed iframe HTML rendering, `Vorschau`/`Nur Text` toggle + reopen reset, monochrome active filter pill, and pagination + reset for Salden, Rechnungen, and Postfach (10 tests).
- `src/main/webui/src/app/features/account/account.spec.ts` - Added pagination tests for `Meine Rechnungen` (6/page) and `Offene Strichliste` (8/page) (5 tests).
