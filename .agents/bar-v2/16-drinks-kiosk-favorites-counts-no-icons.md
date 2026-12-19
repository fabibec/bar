# 16-drinks-kiosk-favorites-counts-no-icons: Favoriten tab, live tile counts, icon-free tiles

**TL;DR:** `/drinks` and `/kiosk` now default to a personalized `Favoriten` tab, display each member's live open drink count directly on icon-free drink tiles, and hide horizontal category scrollbars.

## What changed
- `Alle` tab -> `Favoriten` tab selected by default on `/drinks` and `/kiosk`, ordering personal favorites, bar-wide popular drinks, then catalog order up to 6 active drinks.
- Drink tiles -> removed all drink icons, emojis, icon boxes, and `resolveDrinkIcon` logic; top row now shows a subtle category color dot plus a live `N×` open-count pill when count > 0.
- Live counts -> `DrinksService` exposes `buildFavoriteDrinks` and `buildOpenDrinkCounts` matching `drinkId` first and falling back to case-insensitive trimmed active drink labels, ignoring non-positive net counts.
- Scrollbars & spacing -> applied `scrollbar-none` to every horizontal category strip and adjusted vertical spacing and dialog padding to avoid clipped borders.
- Missing/invalid API fields (`popularDrinkIds`, `favoriteDrinkIds`, `groupedOpenDrinks`, non-finite IDs/quantities) degrade cleanly to catalog order and zero counts.

## Diagram
```mermaid
flowchart LR
  S[MemberStand + Catalog] --> F[buildFavoriteDrinks]
  S --> C[buildOpenDrinkCounts]
  F --> V{selectedCategoryId}
  V -- null --> FAV[Top 6 Favoriten]
  V -- id --> CAT[Filtered Category]
  C --> BADGE[Tile pill N× when > 0]
```

## Assumptions
| Assumed | Why | If wrong / how to check |
|---|---|---|
| `Favoriten` displays up to 6 active drinks (`maxCount = 6`) | Matches the handoff default and keeps a 2x3 / 3x2 grid compact | Change the default `maxCount` parameter in `buildFavoriteDrinks` in `drinks.service.ts` |
| Category tab strip renders whenever `sortedCategories().length > 0` (previously `> 1`) | Even with a single category, `Favoriten` (top 6) differs from the full category list | Change `> 0` back to `> 1` in `drinks.html` and `kiosk.html` |
| Open count badge uses `data-testid="drink-open-count-<id>"` on both `/drinks` and `/kiosk` | Specified verbatim under shared `/drinks` and `/kiosk` tile layout requirements | Rename the kiosk attribute to `kiosk-drink-open-count-` in `kiosk.html` and `kiosk.spec.ts` |
| `groupedOpenDrinks` rows for the same `drinkId` are summed as net quantities | Handles price changes or `-1` corrections within the open period | Filter individual rows instead of net sums in `buildOpenDrinkCounts` |

## Files & tests
- `src/app/core/drinks.service.ts` - Extended DTOs, removed `resolveDrinkIcon` and unused Lucide icon imports, added `buildFavoriteDrinks` and `buildOpenDrinkCounts`.
- `src/app/features/drinks/drinks.{ts,html}` - Replaced `Alle` with `Favoriten`, removed drink tile icons, added live `N×` open count pills, added `scrollbar-none`.
- `src/app/features/kiosk/kiosk.{ts,html}` - Same `Favoriten`, icon-free tile, live `N×` count pill, and `scrollbar-none` polish for kiosk mode.
- Tests: `drinks.service.spec.ts` (18 tests), `drinks.spec.ts` (4 tests), `kiosk.spec.ts` (4 tests) — all 26 passing; Biome, `tsc --noEmit`, and Semgrep (`p/typescript`) clean.
