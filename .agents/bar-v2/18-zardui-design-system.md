# 18-zardui-design-system: ZardUI Monochrome Design System, Modal Spacing Fix & Pagination Primitives

**TL;DR:** Replaced the iOS/glassmorphism tokens and controls with a crisp monochrome ZardUI (shadcn/ui Zinc) design system, permanently fixed modal bottom clipping via a sticky-header/scrollable-body `z-dialog`, upgraded `AppShellComponent` to solid opaque monochrome navigation, and added `z-pagination`, `z-alert`, `z-empty`, card sub-directives, and table directives.

## What changed
- `styles.css`: Swapped `:root` and `.dark` tokens to shadcn/ui Zinc monochrome (`--accent: #18181b` / `#fafafa` with `--accent-foreground`), solid `--glass-bg`, crisp `0.75rem`/`0.5rem` radii, Inter/Geist font stack, and flat bordered `.hig-card` while preserving `@layer base`/`components`/`utilities`.
- `z-dialog`: Switched to a flex column panel (`max-h-[88vh] overflow-hidden p-0`) with a sticky bordered header (`px-6 py-4`) and an internally scrolling body (`min-h-0 flex-1 overflow-y-auto px-6 py-5 pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))]`) so modal content never sits flush against the bottom rounded edge.
- Existing shared controls (`button`, `badge`, `tabs`, `switch`, `input`, `select`, `skeleton`, `toast-container`, `avatar`, `card`): Aligned to crisp ZardUI monochrome styling, square `rounded-lg` icon buttons, monochrome switch/tabs/badges, solid bordered toasts, dark-mode contrast fallback on `z-avatar`, and semantic `[z-card-header|title|description|content|footer]` directives.
- New ZardUI primitives exported from `shared/components/index.ts`: `ZPaginationComponent` (`z-pagination`) with range summary, smart ellipsis slots, and `effect()` auto-clamping; `ZAlertComponent` (`z-alert`) with ARIA `alert`/`status` roles; `ZEmptyComponent` (`z-empty`); and `table[z-table]` + header/body/row/head/cell directives.
- `app-shell.component.ts`: Solid opaque header and fixed bottom nav with subtle monochrome active tab highlight (`bg-[var(--surface-muted)] text-[var(--text)] font-semibold`), replacing iOS blue accents.

## Assumptions
| Assumed | Why | If wrong / how to check |
|---|---|---|
| `z-pagination` displays `itemLabel` verbatim (`1–10 von 22 Einträge`, `0 Rechnungen`) without German dative inflection | Mutating arbitrary `itemLabel` strings can corrupt nouns (`Rechnungen`, `E-Mails`, custom labels); verbatim rendering is predictable for callers and tests | Pass dative labels directly (e.g. `itemLabel="Einträgen"`) or change the template in `pagination.component.ts` |
| `z-button` `size="icon"` keeps `min-h-[44px] min-w-[44px] h-11 w-11` while switching to `rounded-[var(--radius-control)]` | Preserves 44px mobile/kiosk touch targets while replacing circular iOS pills with crisp ZardUI squares | Adjust `size.icon` in `button.component.ts` |
| `z-dialog` body adds `min-h-0` alongside `flex-1 overflow-y-auto` | Prevents flexbox items from overflowing `max-h-[88vh]` even when callers pass `overflow-y-auto` in `class` | Inspect `dialog.component.ts` |
| `z-avatar` falls back to `text-[var(--accent-foreground)]` when no custom hex `color` is set | In dark mode `--accent` is `#fafafa`, so hardcoded `text-white` would lose contrast | Check `hasCustomColor` in `avatar.component.ts` |
| `z-pagination` clamps non-finite/negative `totalItems`, `pageSize < 1`, and out-of-range `page` inputs defensively | Prevents `NaN` ranges or empty pages when filters shrink datasets | Check `safeTotalItems`, `safePageSize`, and `currentPage` in `pagination.component.ts` |

## Files & tests
- `src/main/webui/src/styles.css` — Zinc light/dark tokens and layered flat `.hig-card`/`.glass-surface`.
- `src/main/webui/src/app/shared/components/{button,card,dialog,badge,tabs,switch,skeleton,toast-container,avatar}.component.ts`, `{input,select}.directive.ts` — ZardUI monochrome upgrades and `z-dialog` sticky-header/padded-body layout.
- `src/main/webui/src/app/shared/components/{pagination,alert,empty}.component.ts`, `table.directive.ts`, `index.ts` — new ZardUI primitives and barrel exports.
- `src/main/webui/src/app/layout/app-shell.component.ts` — solid opaque ZardUI shell with monochrome active nav pill.
- Tests: `src/main/webui/src/app/shared/components/pagination.component.spec.ts` (5 unit tests covering range status, prev/next boundary disabling, `>5` pages ellipsis slots, auto-clamping on `totalItems` shrink, hiding on `<=1` page + `alwaysShowStatus`, and `0` items / invalid `pageSize`); full suite 15/15 files (105/105 tests) green.
