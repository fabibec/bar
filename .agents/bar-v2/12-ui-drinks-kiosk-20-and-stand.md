# 12-ui-drinks-kiosk-20-and-stand: Crisp Icons, 20+ Member UX & Live "Mein Stand"

**TL;DR:** Fixed raw Material icon slugs on `/drinks` and `/kiosk`, replaced sprawling member lists with compact searchable selection built for 20+ people, and added live **"Mein Stand"** balance/tab dialogs to both views.

## What changed
- Drink icons: raw slugs (e.g. `sports_bar`, `wine_bar`) -> crisp Lucide icons via self-contained `resolveDrinkIcon()`; short non-ASCII emojis pass through, unknown ASCII/malformed strings fall back to `Beer` (never raw text).
- `/drinks` member bar: horizontal scroll pill list -> compact Target Person Bar (`Ich`, active target chip, `Person wählen (N)`) + live Stand pill (`Offen: X,XX €`) opening a Stand dialog and searchable 2-column picker dialog.
- `/kiosk` flow: single combined view -> 2-state flow: State 1 compact responsive member grid (`2–5` columns, instant search auto-shown at >10 members); State 2 active member header (live Stand, `Stand ansehen`, `Fertig`) + spacious drink tiles.
- Live Stand refresh: `GET /api/balances/member/{userId}` refreshes on member switch, dialog open, `+1`, `-1`, custom entry, and Undo, with stale-response sequence guards and explicit error/retry states.
- Kiosk idle safety: `"Mein Stand"` interactions reset the 20 s idle timer; timer expiry or pressing `Fertig` returns to State 1, clears selection/stand state, and closes the Stand dialog.

## Diagram
```mermaid
stateDiagram-v2
  [*] --> MemberGrid: State 1 (Wer bist du?)
  MemberGrid --> ActiveMember: tap name (loads Stand)
  ActiveMember --> StandDialog: tap "Stand ansehen"
  StandDialog --> ActiveMember: close / reset idle timer
  ActiveMember --> ActiveMember: +1 / -1 / Undo (refreshes Stand + timer)
  ActiveMember --> MemberGrid: "Fertig" or 20s idle timeout
  StandDialog --> MemberGrid: 20s idle timeout (closes dialog)
```

## Assumptions
| Assumed | Why | If wrong / how to check |
|---|---|---|
| `resolveDrinkIcon` stays self-contained in `drinks.service.ts` | Keeps Task 12 independent of parallel Task 11 (`shared/components/drink-icon.component.ts`). | Deduplicate onto the shared helper after both branches merge. |
| Empty/null icon returns `{ lucideIcon: null, emoji: null }`; unknown ASCII/invalid strings fall back to `Beer` | Avoids showing raw text slugs or pure punctuation/markup while keeping un-iconed drinks visually minimal (color dot fallback). | Adjust fallback inside `resolveDrinkIcon` in `src/app/core/drinks.service.ts`. |
| Emoji pass-through requires `!/[a-zA-Z0-9_]/`, non-ASCII char, and UTF-16 `length <= 8` | Prevents ASCII punctuation (`---`) or multi-emoji/injection strings from rendering as text. | Raise the length cap if ZWJ emoji sequences should pass through. |
| Kiosk search input uses `data-testid="kiosk-search-input"` and shows when `> 10` members | Avoids matching existing `[data-testid^="kiosk-member-"]` member-card selectors and stays minimal for small groups. | Change `MEMBER_SEARCH_THRESHOLD` in `src/app/features/kiosk/kiosk.ts`. |
| Opening `"Mein Stand"` dialog triggers a fresh `GET /api/balances/member/{userId}` | Ensures guests see up-to-date totals even if another device booked in the meantime. | Remove the extra call in `openStandDialog()` if caching is preferred. |
| `formatShortDate` formats `YYYY-MM-DD` directly as `DD.MM.YYYY` | Avoids local timezone shifting due dates by one day. | Switch to `Intl.DateTimeFormat` if locale-aware formatting is needed. |

## Files & tests
- `src/app/core/drinks.service.ts` - Added Stand DTO interfaces, `getMemberStand`, `resolveDrinkIcon`, and `formatShortDate`.
- `src/app/features/drinks/drinks.{ts,html}` - Target Person Bar, searchable picker dialog, Stand pill & dialog, Lucide/emoji drink cards, `min-h-[38px]` category pills, `h-10 w-10` minus button.
- `src/app/features/kiosk/kiosk.{ts,html}` - 2-state member grid + search (>10), active header card, live `"Mein Stand"` dialog with idle reset and auto-close, Lucide/emoji drink cards.
- Tests: `drinks.service.spec.ts` (16 passed: Stand GET, icon slug/emoji/fallback/malformed cases, date formatting), `drinks.spec.ts` (4 passed: 22-member search/select, Stand dialog & refresh on `+1`/`-1`/Undo/custom, zero `sports_bar`), `kiosk.spec.ts` (4 passed: 2-state 20-member grid + search, Stand dialog, `+1`/Undo refresh, 20 s idle auto-close, `Fertig`, PIN exit & 429, zero raw slugs).
