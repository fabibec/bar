# 22-ux-audit: Live UX & Visual QA Audit + Modal/Tab/Table Polish

**TL;DR:** Visually audited all 27 Dark/Light Mobile & Tablet Playwright screenshots across every route and modal, confirmed crisp ZardUI Zinc styling across the app, and fixed 3 real visual defects found during inspection (scrollable modal bottom clipping, mobile `Einstellungen` tab truncation, and 2-line price wrapping in Admin Getränke).

## What changed
- **Scrollable `<z-dialog>` bottom frame padding (`dialog.component.ts`):** Moved `pb-[calc(1rem+env(safe-area-inset-bottom,0px))]` onto the outer dialog panel and kept `pb-2` on `[data-testid="z-dialog-body"]` (`24px` total at rest/scroll end). Scrolled content in `Mein Stand` (`14`, `15`) and Invoice Detail (`21`) can no longer clip flush against the rounded bottom border.
- **Responsive `<z-tabs>` mobile sizing (`tabs.component.ts`):** Changed tab triggers from `flex-1` to `flex-auto sm:flex-1` so longer labels like `Einstellungen` in `/admin` (`25`, `27`, `29`, `30`) render untruncated on `390px` mobile while staying equal-width on `sm+`.
- **Single-line Admin drink prices & categories (`admin.ts`):** Added `whitespace-nowrap` to `Kategorie` and `Preis` cells in `drinks-table` so prices (`2,00 €`) never wrap onto two lines on `390px` mobile (`27`).

## Screenshot Inspection Summary (27/27 Inspected)
| Screenshot(s) | Route / State | Visual Verdict |
|---|---|---|
| `01`, `02` | `/login` Mobile Dark & Light | PASS — sharp bottle icon, ZardUI card, search, 6/page pagination (`1–6 von 24 Konten`) |
| `03`, `04` | `/dashboard` Mobile Dark & Light | PASS — centered `20,4 °C`, single-row `54 %` / `92 %` / `→ Stabil` (no `–`), crisp contrast |
| `05` | `/history` Mobile Dark | PASS — `z-tabs`, KPI cards, Chart.js temperature + heating band, switch events table |
| `06`, `07`, `09`, `10` | `/drinks` Mobile Dark & Light + scrolled | PASS — `Favoriten` default, zero scrollbars, zero drink icons, `3×`/`1×`/`1×` badges, muted disabled `-`, solid opaque bottom nav |
| `08` | `/drinks` `Person wählen` Mobile Dark | PASS — clean bottom-sheet modal, search, 8/page pagination, generous bottom padding |
| `11`, `12`, `13`, `13b` | `/kiosk` Tablet Dark & Light + `Freie Ausgabe` | PASS — unpaginated 22-member grid, zero ticker pill, zero icons/scrollbars, clean `Freie Ausgabe` presets |
| `14`, `15` | `/kiosk` `Mein Stand` Tablet Dark & Light | FIXED — scrolled `Letzte Buchungen` touched rounded bottom edge; resolved via outer panel bottom frame in `<z-dialog>` |
| `16`, `17` | `/account` Mobile Dark & Light | PASS — flat monochrome `GESAMT OFFEN` card, zero gradient |
| `18`, `19`, `20` | `/billing` Salden + `Rechnungen erstellen` | PASS — 10/page pagination (`1–10 von 22`), crisp dialog spacing & bottom padding |
| `21` | `/billing` Invoice Detail Mobile Dark | FIXED — scrolled bottom clipped flush to modal edge; resolved via `<z-dialog>` outer bottom frame |
| `23` | `/billing` Outbox HTML Preview Mobile Dark | PASS — `<iframe sandbox="">` renders styled `#0f224a` HTML template (`OFFENER BETRAG`, `5,50 €`, positions, zero raw HTML/`unsafe:`) |
| `25`, `27`, `29`, `30` | `/admin` Nutzer, Getränke, Einstellungen, Protokoll | FIXED — `Einstellun...` tab truncation resolved in `<z-tabs>`; `2,00\n€` wrapping resolved in `drinks-table`; circular swatches, zero drink icons, block labels, and Protokoll spacing all PASS |

## Assumptions
| Assumed | Why | If wrong / how to check |
|---|---|---|
| `16px` outer panel bottom padding + `8px` inner scroll bottom padding (`24px` total) balances both scrolled and non-scrolled dialogs | Prevents clipped scroll items from touching the rounded bottom border while keeping total bottom whitespace identical to the prior `24px` | Adjust `pb-[calc(1rem+...)]` / `pb-2` in `dialog.component.ts` |
| `flex-auto sm:flex-1` on `<z-tabs>` keeps 2-, 3-, and 4-tab bars balanced on `390px` mobile without overflow | Equal-width `flex-1` gave `Nutzer` wasted space while starving `Einstellungen`; `sm:flex-1` preserves equal widths on tablet/desktop | Revert or override per instance via `[class]` input on `z-tabs` |
| Backend email header wrapping (`Rechnung BAR-2026-0001` inside `340px` mobile iframe preview) is acceptable as-is | Email template targets standard `560–600px` mail clients and remains fully legible on mobile; avoids out-of-scope backend changes | Edit `InvoiceEmailTemplate` if mobile iframe header stacking is desired |
| Live server on `:8080` still serves the pre-fix bundle until parent repackages/restarts | Subagent does not kill or restart the parent's running dev server daemon | Rebuild via `./mvnw package -DskipTests` and restart server before re-capturing `14`, `15`, `21`, `25`, `27` |

## Files & tests
- `src/main/webui/src/app/shared/components/dialog.component.ts` — outer panel bottom frame padding + `data-testid="z-dialog-body"`
- `src/main/webui/src/app/shared/components/dialog.component.spec.ts` — unit tests for outer frame padding and Escape close
- `src/main/webui/src/app/shared/components/tabs.component.ts` — `flex-auto sm:flex-1` responsive mobile tab sizing
- `src/main/webui/src/app/shared/components/tabs.component.spec.ts` — unit tests for responsive flex classes and tab selection
- `src/main/webui/src/app/features/admin/admin.ts` — `whitespace-nowrap` on `Kategorie` and `Preis` cells in `drinks-table`
- `src/main/webui/src/app/features/admin/admin.spec.ts` — unit test verifying `whitespace-nowrap` on `drinks-table` cells
- Verification: `biome check .` (77 files, 0 issues), `tsc --noEmit` (0 errors), `ng test --watch=false` (17 files / 128 tests passed), `pnpm run build` (clean), `semgrep scan --config p/typescript --error` (315 rules, 0 findings).
