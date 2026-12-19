# 15-shared-shell-account-admin-billing-polish: Shell, Account, Billing & Admin Design Polish

**TL;DR:** Fixed Tailwind v4 layer/block spacing regressions, made the bottom navigation bar solid opaque, enabled automatic PWA reload on service-worker updates, replaced the harsh Account gradient card with a calm elevated HIG card, refined Billing dialog/filter spacing, and replaced Admin's color picker and drink icons with circular swatches and subtle category dots.

## What changed
- Wrapped base resets, component classes (`.hig-card`, `.glass-surface`), and utility helpers in CSS `@layer base`/`components`/`utilities`, added `host: { class: 'block' }` to `ZCardComponent`, `ZTabsComponent`, `ZSeparatorComponent`, and `ZSkeletonComponent`, and fixed `ZDialogComponent` bottom padding (`p-6` + `pb-[calc(1.5rem+env(safe-area-inset-bottom,0px))]`, header `pb-4`).
- Replaced `glass-surface` with solid opaque `bg-[var(--surface)]` on the fixed bottom navigation bar and sticky header in `AppShellComponent`.
- Added optional `SwUpdate` `VERSION_READY` auto-activation and page reload in `App` with structured warning logs on activation failure.
- Replaced the dark-to-blue gradient balance hero card in `AccountComponent` with a calm elevated `hig-card` and two muted inset sub-tiles (`rounded-2xl bg-[var(--surface-muted)]`).
- Improved `BillingComponent` and `AdminComponent`: `block` on all `<label>` elements, `space-y-5` vertical rhythm, `.scrollbar-none` horizontal filter strips, circular Apple color swatch picker (`role="radiogroup"`) in Admin categories, and complete removal of drink icons (`DrinkIconComponent` deleted; `icon: null` sent on drink create/update; category color dot kept).

## Assumptions
| Assumed | Why | If wrong / how to check |
|---|---|---|
| Sticky top header uses solid `bg-[var(--surface)]` to match the opaque bottom bar | Handoff allowed `bg-[var(--surface)]/95` or solid `bg-[var(--surface)]`; solid avoids bleed-through consistently | Change `<header>` class in `app-shell.component.ts` |
| Uncategorized drinks fall back to `#8E8E93` (neutral Apple gray) for their list dot | Not specified; matches the palette's neutral gray swatch | Update `categoryColorById` in `admin.ts` |
| `toggleDrinkActive` also sends `icon: null` alongside create/edit | Keeps drink updates consistent with complete icon removal | Preserve `drink.icon` in `toggleDrinkActive` in `admin.ts` if legacy icons should persist |
| Existing categories with lowercase hex colors match palette swatches case-insensitively | Existing seed/test data uses `#007aff` while palette uses `#007AFF` | Check `isCategoryColorSelected` in `admin.ts` |

## Files & tests
- `src/main/webui/src/styles.css` — layered CSS base/components/utilities so Tailwind v4 spacing utilities are never overridden.
- `src/main/webui/src/app/app.ts` — `SwUpdate` `VERSION_READY` auto-activate and reload.
- `src/main/webui/src/app/layout/app-shell.component.ts` — solid opaque bottom nav and header.
- `src/main/webui/src/app/shared/components/{card,tabs,separator,skeleton,dialog}.component.ts`, `index.ts` — `host: { class: 'block' }`, dialog padding fix, removed `DrinkIconComponent` export.
- Deleted `src/main/webui/src/app/shared/components/drink-icon.component.{ts,spec.ts}`.
- `src/main/webui/src/app/features/account/account.{ts,spec.ts}` — calm solid balance card and updated test asserting zero `bg-gradient-to-br`.
- `src/main/webui/src/app/features/billing/billing.{ts,spec.ts}` — dialog/tab spacing, `block` labels, `.scrollbar-none` filter strip, and unit test.
- `src/main/webui/src/app/features/admin/admin.{ts,spec.ts}` — color swatch `radiogroup`, drink icon removal, category dots, `block` labels, `.scrollbar-none` audit filters, and unit tests.
- Tests: `biome check` (22 files, 0 errors), `tsc --noEmit` (0 errors), `ng test --watch=false --include="src/app/features/{account,billing,admin}/*.spec.ts"` (3 files, 18/18 passed).
