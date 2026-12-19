# 20-admin-dashboard-history-login-zardui: ZardUI adoption and pagination for Admin, Dashboard, History, and Login

**TL;DR:** Migrated `/admin`, `/dashboard`, `/history`, and `/login` to pure ZardUI components with dark-mode-safe Zinc monochrome contrast and client-side `<z-pagination>` across all growing lists.

## What changed
- `/admin`: Replaced ad-hoc cards/lists with `z-card` semantic directives, `z-table`, `z-alert`, `z-empty`, and `<z-pagination>` for Nutzer (10/page, resets on search), Getränke (10/page), and Protokoll (12/page, resets on filter, fetches `limit=100`); preserved circular color swatches, zero drink icons, `.scrollbar-none`, and fixed active pill contrast to `text-[var(--accent-foreground)]`.
- `/dashboard`: Adopted semantic `z-card-*` headers/content/footers, `z-badge`, `z-button`, `z-alert`, and monochrome Zinc quick-action cards while keeping semantic green/amber/red status badges only for heating state, link status, and low battery.
- `/history`: Migrated timeframe switcher to `z-tabs`, errors/empty states to `z-alert`/`z-empty`, chart tokens to light/dark CSS variables, and added a newest-first `z-table` of relay switch events with `<z-pagination [pageSize]="10">` resetting on timeframe switch.
- `/login`: Adopted semantic `z-card-*`, `z-alert`, `z-empty`, framed app icon (`rounded-xl border border-[var(--border)] shadow-sm`), and dev-mode search (when > 6 users, icon inside positioned `<span>`) with `<z-pagination [pageSize]="6">` resetting on search.

## Assumptions
| Assumed | Why | If wrong / how to check |
|---|---|---|
| Keep `3T` (72h) alongside `24h`, `7T`, `14T` in `/history` `z-tabs` | Existing `history.spec.ts` tests all four `TIMEFRAME_OPTIONS` (`24`, `72`, `168`, `336`) | Remove `{ label: '3T', hours: 72 }` from `TIMEFRAME_OPTIONS` in `history.ts` and `history.spec.ts` |
| Sort `/history` switch events newest-first in the table | Recent relay changes are most relevant at the top of page 1 | Reverse comparator in `sortedSwitches` in `history.ts` |
| No destructive-action confirmation `z-dialog` added in `/admin` | Existing delete flows act immediately with toast/archive feedback and no modal was specified | Wrap `deleteCategory`/`deleteDrink` in `<z-dialog>` in `admin.ts` if confirmation is desired |
| `/login` dev search matches `displayName`, `username`, `email`, and `roles` | Makes locating role-specific dev accounts fast across 24 seeded users | Narrow filter predicate in `filteredDevUsers` in `login.ts` |

## Files & tests
- `src/main/webui/src/app/features/admin/admin.ts` - ZardUI tables/cards/alerts/empty states, contrast fix, and pagination on Nutzer/Getränke/Protokoll.
- `src/main/webui/src/app/features/dashboard/dashboard.ts` - Semantic `z-card` layout, `z-alert`, `z-button`, monochrome quick actions.
- `src/main/webui/src/app/features/history/history.ts` - `z-tabs` timeframes, `z-alert`/`z-empty`, switch-event `z-table` + `z-pagination`.
- `src/main/webui/src/app/features/login/login.ts` - Semantic `z-card`, `z-alert`, dev-user search + `z-pagination` (6/page).
- Tests (`admin.spec.ts`, `dashboard.spec.ts`, `history.spec.ts`): 41/41 passing, including pagination & reset tests for Nutzer, Getränke, Protokoll, and switch events, contrast checks, and `z-alert`/`z-card-*`/`z-tabs`/`z-empty` assertions.
