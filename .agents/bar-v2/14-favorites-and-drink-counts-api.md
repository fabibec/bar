# 14-favorites-and-drink-counts-api: Favorites, popular drinks, and per-drink open counts API

**TL;DR:** Extended `MemberStandDTO` with `drinkId` on `groupedOpenDrinks` and per-user `favoriteDrinkIds`, and added bar-wide `popularDrinkIds` to `CatalogResponse` so the UI can render live per-drink open counts (`3x`) and a smart `Favoriten` tab.

## What changed
- `MemberStandDTO.GroupedDrink`: added nullable `Long drinkId` (`null` for custom bookings, catalog ID for catalog drinks) and grouped `drink_entry` by `drink_id, label, unit_price_cents`.
- `MemberStandDTO` / `BalanceService`: added immutable `favoriteDrinkIds` ranking up to 8 active catalog drinks booked for the target user by `SUM(quantity) DESC, MAX(created_at) DESC, drink_id ASC` (`HAVING SUM(quantity) > 0`), excluding soft-deleted, inactive, custom, and net-zero entries while keeping the DTO strictly privacy-safe (no email, OIDC sub, roles, or username).
- `CatalogDTOs.CatalogResponse` / `CatalogService`: added immutable `popularDrinkIds` ranking up to 8 active catalog drinks across all bar bookings with the same ordering and exclusion rules, returning `List.of()` when empty.

## Assumptions
| Assumed | Why | If wrong / how to check |
|---|---|---|
| `favoriteDrinkIds` and `popularDrinkIds` count all non-deleted entries including invoiced ones | Favorites and bar popularity should survive monthly invoicing cycles | Add `AND e.invoice_id IS NULL` in `BalanceService.fetchFavoriteDrinkIds` / `CatalogService.fetchPopularDrinkIds` |
| Cap of 8 IDs (`LIMIT 8`) for both lists | Matches the frontend `Favoriten` tab contract | Update `FAVORITE_DRINKS_LIMIT` in `BalanceService.java` or `POPULAR_DRINKS_LIMIT` in `CatalogService.java` |
| Inactive drinks are excluded from `popularDrinkIds` even when `includeInactive=true` (admin) | Prevents archived drinks from appearing in `Favoriten` | Adjust `CatalogService.fetchPopularDrinkIds` if admin catalog view should rank inactive drinks |
| `GROUP BY drink_id, label, unit_price_cents` separates custom entries from same-named catalog drinks | Keeps live per-drink `drinkId` badge counts accurate without attributing custom entries to a catalog item | Check `BalanceService.fetchGroupedOpenDrinks` |
| `CatalogValidationAndServiceTest` runs as `@QuarkusTest` | Validates native PostgreSQL SQL on `/api/catalog` directly within the allowed test file | Check `src/test/java/bar/app/drinks/CatalogValidationAndServiceTest.java` |

## Files & tests
- `src/main/java/bar/app/billing/MemberStandDTO.java` - Added `drinkId` to `GroupedDrink` and `favoriteDrinkIds` to `MemberStandDTO`.
- `src/main/java/bar/app/billing/BalanceService.java` - Selected nullable `drink_id` in `fetchGroupedOpenDrinks` and added `fetchFavoriteDrinkIds`.
- `src/main/java/bar/app/drinks/dto/CatalogDTOs.java` - Added `popularDrinkIds` to `CatalogResponse`.
- `src/main/java/bar/app/drinks/service/CatalogService.java` - Added `fetchPopularDrinkIds` and wired it into `getCatalog`.
- Tests: `MemberStandTest` (verified catalog `drinkId`, `null` for custom entries, PII non-leakage, `favoriteDrinkIds` ranking, tie-breakers, cap at 8, and exclusions); `CatalogValidationAndServiceTest` (verified `CatalogResponse` record, empty `popularDrinkIds`, bar-wide ranking, tie-breakers, cap at 8, and exclusions including `includeInactive=true`).
