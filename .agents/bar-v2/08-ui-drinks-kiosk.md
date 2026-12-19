# 08-ui-drinks-kiosk

## TL;DR
Implemented `DrinksService`, the mobile-first **Strichliste** view (`/drinks`), and the fullscreen **Kiosk Mode** view (`/kiosk`) with strict input validation, integer cent helpers, 5 s Undo toasts, recent activity feed, 20 s idle auto-reset, and a PIN-protected exit modal.

## Changes
- `src/app/core/drinks.service.ts`
  - Added typed DTO interfaces matching backend Java records: `CatalogResponseDto`, `DrinkCategoryDto`, `DrinkDto`, `DeleteDrinkResponseDto`, `DrinkEntryDto`, `CreateDrinkEntryRequest`, `ActivityLogDto`, `VerifyPinResponseDto`, plus catalog/entry/activity request & query types.
  - Implemented `DrinksService` HTTP methods: `getCatalog`, `createCategory`, `updateCategory`, `deleteCategory`, `createDrink`, `updateDrink`, `deleteDrink`, `createEntry`, `listEntries`, `deleteEntry`, `listActivity`, `verifyKioskPin`.
  - Added pure helpers: `formatEur` (integer math, German format), `parseEurToCents` (strict regex, rejects negative/zero/>1.000,00 €/NaN/malformed strings), `safeHexColor`, `formatRelativeTime`, and `extractErrorMessage`.
- `src/app/core/drinks.service.spec.ts`
  - Unit tests for `formatEur`, `parseEurToCents` edge cases, catalog CRUD, entries, activity, and kiosk PIN verification HTTP calls.
- `src/app/features/drinks/drinks.ts` & `src/app/features/drinks/drinks.html`
  - Horizontal scrollable Person Picker (`ZAvatarComponent`), defaulting to current user, with `"Buchen für <Name>"` banner and `"Für mich"` reset when booking for someone else.
  - Category filter pills (`Alle` + colored categories).
  - Tactile 2/3-column drink tile grid with `+1` primary tap, `-1` corner button, per-action in-flight guard, and 5 s Undo toast calling `deleteEntry`.
  - `Eigener Betrag` dialog (`ZDialogComponent`) with strict label, euro amount (`parseEurToCents`), and note validation.
  - Collapsible `Letzte Aktivitäten` feed with relative timestamps and `App`/`Kiosk` badges.
- `src/app/features/drinks/drinks.spec.ts`
  - Tests friend selection, `+1`/`-1` bookings, Undo toast deletion, custom entry validation & submission, and category filtering.
- `src/app/features/kiosk/kiosk.ts` & `src/app/features/kiosk/kiosk.html`
  - Zero-chrome fullscreen layout with slim top bar (bar name, live booking ticker pill, discreet lock/exit icon button).
  - Alphabetical member chips from `/api/users/directory` with live idle countdown.
  - Large touch drink tiles forcing `source: 'KIOSK'`, disabled until a member is selected, with 5 s Undo toast and 20 s idle auto-reset (`KIOSK_IDLE_RESET_MS`).
  - PIN exit dialog with numeric touch keypad (4–8 digits, clear, backspace, submit), masked dots, immediate PIN clearing on dispatch, never logging or storing PIN, handling `pinConfigured: false`, `valid: true`, `attemptsRemaining`, and HTTP `429`.
- `src/app/features/kiosk/kiosk.spec.ts`
  - Tests alphabetical directory sorting, forced `KIOSK` source, 20 s idle auto-reset after activity, valid/invalid PIN flows, HTTP `429` feedback, and kiosk-only redirect to `/login`.

## Assumptions
| Area | Assumption | Impact if wrong |
| --- | --- | --- |
| Custom amount max | `parseEurToCents` enforces `0,01 €`–`1.000,00 €` (1–100.000 cents), matching the prompt and avoiding ambiguous thousands separators (only `^\d+(?:[.,]\d{1,2})?$` accepted). | Entries above 1.000 € or typed as `1.000,00` are rejected client-side and must be adjusted in `parseEurToCents`. |
| Kiosk exit target | When unlocked (`valid === true` or `pinConfigured === false`), kiosk-only users redirect to `/login` while users with member/treasurer/admin roles redirect to `/dashboard`. | If kiosk-only accounts should stay logged in on another route, adjust `targetRoute` in `KioskComponent.submitPin`. |
| Activity feed scope | `/drinks` queries `GET /api/activity?limit=10&category=DRINK` and `/kiosk` queries `limit=1&category=DRINK` for the ticker; no polling/WebSocket push for drink activity yet. | Other devices' bookings appear after reload or next local booking/undo. |
| Undo grace window | Undo toast stays visible for 5 s (`DELETE /api/entries/:id`); backend permits deletion for target user, admins/treasurers, or actor within 15 minutes. | Older or already-billed entries return an error surfaced cleanly via toast. |
| Kiosk PIN length | Touch keypad allows 4–8 numeric digits to match backend PIN policy. | Non-numeric or shorter/longer PINs cannot be submitted from the keypad. |

## Verification
- `pnpm exec biome check src/app/core/drinks.service.ts src/app/core/drinks.service.spec.ts src/app/features/drinks src/app/features/kiosk` → passed (`Checked 6 files in 11ms. No fixes applied.`)
- `pnpm exec tsc --noEmit` → passed (0 errors)
- `pnpm exec ng test --watch=false --include="src/app/core/drinks.service.spec.ts" --include="src/app/features/{drinks,kiosk}/*.spec.ts"` → passed (`3 passed`, `15 passed` in `1.28s`)
- `pnpm run build` → passed (`dist/webui`, 0 errors/warnings)
