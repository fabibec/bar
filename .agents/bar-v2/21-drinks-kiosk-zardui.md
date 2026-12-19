# 21-drinks-kiosk-zardui: ZardUI Polish & Scoped Pagination for Drinks and Kiosk

**TL;DR:** Polished `/drinks` and `/kiosk` to monochrome ZardUI styling with Dark-mode-safe contrast, fixed clipped bottom spacing inside `"Mein Stand"` and picker dialogs, and added pagination strictly to `/drinks` while keeping `/kiosk` unpaginated.

## What changed
- Removed redundant inner `max-h-[...]` / `overflow-y-auto` wrappers inside `<z-dialog>` modals (`Mein Stand` on `/drinks` and `/kiosk`, `Person wählen` on `/drinks`) so `ZDialogComponent` owns scrolling and bottom safe-area padding.
- Replaced hardcoded `bg-[var(--accent)] text-white` states with `bg-[var(--accent)] text-[var(--accent-foreground)]`, upgraded open-count pills to `<z-badge variant="default">`, and adopted `z-card`, `z-button`, `z-badge`, `z-alert`, and `z-empty` across both views.
- Added `<z-pagination>` to `/drinks` only: `Person wählen` picker (`pageSize = 8`, resets to page 1 on search or reopen) and `Letzte Buchungen` (`pageSize = 5`, resets to page 1 on reload); raised `/drinks` activity fetch limit from `10` to `25`.
- Preserved `/kiosk` unpaginated 2-state flow, `Favoriten` default tab (no `Alle`), `.scrollbar-none` strips, icon-free drink tiles, and positioned search icon wrappers.

## Assumptions
| Assumed | Why | If wrong / how to check |
|---|---|---|
| `/drinks` activity fetch limit raised to `25` | `10` yielded only 2 pages at `pageSize = 5`; `25` provides up to 5 pages well below backend `MAX_LIMIT = 200` | Change `ACTIVITY_LIMIT` in `drinks.ts` |
| Activity card heading renamed `Letzte Aktivitäten` → `Letzte Buchungen` | Matches empty-state text, pagination `itemLabel="Buchungen"`, and task wording; no tests referenced the old label | Revert heading text in `drinks.html` |
| `activityPage` resets to `1` on `loadActivity()` | Keeps newly created or undone bookings immediately visible on page 1 | Remove `this.activityPage.set(1)` in `drinks.ts` |
| Kiosk Stand dialog idle-timer interaction uses `click` + `pointerdown` | Inner `overflow-y-auto` wrapper was removed so `scroll` now happens on `ZDialogComponent`'s body container | Add a scroll-event output to `ZDialogComponent` if touch-scroll without pointerdown must also reset idle timer |

## Files & tests
- `src/main/webui/src/app/features/drinks/drinks.{ts,html}` — ZardUI surfaces/badges/alerts/empty states, Dark-mode-safe accent contrast, removed modal inner scroll wrappers, added pagination for Person picker (`8`) and Letzte Buchungen (`5`).
- `src/main/webui/src/app/features/kiosk/kiosk.{ts,html}` — ZardUI surfaces/badges/alerts/empty states, Dark-mode-safe accent contrast, removed `"Mein Stand"` inner scroll wrapper, kept all member/stand lists unpaginated.
- Tests: `drinks.spec.ts` (6 tests passing: Person picker 8/page + search/reopen reset, Letzte Buchungen 5/page, no inner scroll wrapper on Stand dialog, Favoriten/icon-free/live badge) and `kiosk.spec.ts` (4 tests passing: unpaginated 20-member grid, zero `z-pagination`, no inner scroll wrapper on Stand dialog).
