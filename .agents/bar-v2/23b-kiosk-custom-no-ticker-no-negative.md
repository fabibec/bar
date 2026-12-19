# 23b-kiosk-custom-no-ticker-no-negative: Kiosk custom expenses, no header ticker, no negative drink counts

**TL;DR:** Blocked removing drinks below `0` on `/drinks` and `/kiosk`, added a `"Freie Ausgabe"` dialog with quick presets to `/kiosk`, and removed the `/kiosk` header activity ticker pill.

## What changed
- Drink tile `-` buttons (`drink-minus-*`, `kiosk-drink-minus-*`) are now disabled with muted styling when the member's open count for that drink is `<= 0`, and `bookDrink` guards against negative deltas at `<= 0`.
- Added positive-only `Anzahl` (`1..20`, `min="1"`, `max="20"`) validation to `/drinks` `"Eigener Betrag"` and `/kiosk` `"Freie Ausgabe"`.
- Added `"Freie Ausgabe"` (`z-button variant="outline"` + `z-dialog`) to `/kiosk` with one-tap presets (`Chips`, `Pizza`, `Snacks`, `Essen`), idle-timer reset on interaction, live stand refresh, 5 s `Rückgängig` Undo toast, and automatic close on `clearSelection()` / idle timeout.
- Removed the `/kiosk` header activity ticker pill, `latestTicker` state, and all `/api/activity` calls from `KioskComponent`.

## Assumptions
| Assumed | Why | If wrong / how to check |
|---|---|---|
| `/drinks` `"Eigener Betrag"` gains an explicit `Anzahl` (`custom-qty`, default `1`, `1..20`) input | Prompt requested ensuring `min="1"` and `1..20` validation on `/drinks` `customQty`; existing dialog had hardcoded `quantity: 1` | Adjust `MIN_CUSTOM_QTY`/`MAX_CUSTOM_QTY` or remove the input in `drinks.{ts,html}` |
| `openCountForDrink(id) <= 0` blocks `-1` while stand is still loading (`memberStand() === null`) | Prevents race-condition negative bookings before open counts arrive | Allow `-1` only after `memberStand()` resolves in `drinks.ts`/`kiosk.ts` |
| Kiosk `"Freie Ausgabe"` parses Euro amounts with `parseEurToCents` (`0,01 €`–`1.000,00 €`) and no separate note field | Matches `/drinks` price helper and prompt field list (`Bezeichnung`, `Betrag (€)`, `Anzahl`) | Update bounds in `core/drinks.service.ts` or add a note field in `kiosk.{ts,html}` |
| Quick presets (`Chips`, `Pizza`, `Snacks`, `Essen`) overwrite `customLabel` while keeping it editable | Matches prompt ("fill `customLabel` with one tap (still freely editable)") | Edit `CUSTOM_PRESETS` in `kiosk.ts` |

## Files & tests
- `src/main/webui/src/app/features/drinks/drinks.{ts,html}` - Disabled `-` at `0`, added `bookDrink` negative guard, added `1..20` `customQty` input and validation.
- `src/main/webui/src/app/features/kiosk/kiosk.{ts,html}` - Removed header activity ticker and `/api/activity` requests, disabled `-` at `0` with guard, added `"Freie Ausgabe"` button and dialog.
- Tests: `drinks.spec.ts` (7 passed) and `kiosk.spec.ts` (6 passed) covering `-` disabled/blocked at `0`, invalid custom label/price/qty rejection, `/kiosk` `"Freie Ausgabe"` submit/Undo/idle-close, and zero `/api/activity` calls on `/kiosk`.
