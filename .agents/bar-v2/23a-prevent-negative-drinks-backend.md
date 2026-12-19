# 23a-prevent-negative-drinks-backend: Prevent negative open drink balances

**TL;DR:** Rejects negative custom entries and catalog removals that would push a member's open (unbilled, non-deleted) drink count below zero, serialized via a row-level lock on the target user.

## What changed
- `DrinkEntryValidation.validateCreateRequest`: rejects custom entries (`drinkId == null`) with `quantity < 0` using HTTP `400` (`negative_custom_entry_not_allowed`).
- `DrinkEntryService.createEntry`: for negative catalog quantities (`quantity < 0`), acquires `LockModeType.PESSIMISTIC_WRITE` on the target `AppUser` row, validates the locked target, and sums open entries (`invoiceId IS NULL AND deletedAt IS NULL`) for `(targetUserId, drinkId)`.
- If `currentOpenQty <= 0` or `currentOpenQty + quantity < 0`, logs a structured warning (`event=drink_entry_negative_rejected`, numeric IDs only) and throws HTTP `400` (`negative_quantity_not_allowed`) with a German message naming the drink and removable limit.
- Positive custom entries (including from the `kiosk` role with `source = "KIOSK"`) continue to succeed with HTTP `201`.

## Diagram
```mermaid
flowchart LR
  A[POST /api/entries] --> B{quantity < 0?}
  B -- no --> C[Persist entry 201]
  B -- yes --> D{drinkId == null?}
  D -- yes --> E[400 negative_custom_entry_not_allowed]
  D -- no --> F[Lock target AppUser]
  F --> G{openQty + qty >= 0?}
  G -- yes --> C
  G -- no --> H[400 negative_quantity_not_allowed + warn log]
```

## Assumptions
| Assumed | Why | If wrong / how to check |
|---|---|---|
| Per-drink open balance check excludes invoiced (`invoiceId != null`) and soft-deleted (`deletedAt != null`) entries | Once billed or undone, an entry is no longer part of the user's open tab | Update JPQL in `DrinkEntryService.fetchOpenDrinkQuantity` |
| Pessimistic write lock is acquired on `AppUser` only when `quantity < 0` | Serializes concurrent decrements for the same member without adding lock contention on normal `+1` bookings | Lock unconditionally in `DrinkEntryService.createEntry` if concurrent `+1`/`-1` strict serialization is needed |
| Negative custom entries are rejected at validation time before DB access, with a defensive guard in `DrinkEntryService` | Fails fast for invalid custom payloads while keeping the service invariant self-contained | Adjust `DrinkEntryValidation.validateCreateRequest` |
| Legacy negative balances (`currentOpenQty <= 0`) block further decrements with the "Kein offener Eintrag" message | Prevents existing negative data from going further negative | Inspect `DrinkEntryService.createEntry` |

## Files & tests
- `src/main/java/bar/app/drinks/service/DrinkEntryValidation.java` - Reject negative quantities on custom entries (`drinkId == null`).
- `src/main/java/bar/app/drinks/service/DrinkEntryService.java` - Lock target `AppUser` on negative quantities, compute open `(targetUserId, drinkId)` sum, reject underflow with structured warning log.
- `src/test/java/bar/app/drinks/DrinkEntryNegativeGuardTest.java` - `@QuarkusTest` covering zero-open rejection, over-subtraction, exact-zero boundary, invoiced exclusion, soft-deleted exclusion, negative custom entry rejection, and positive kiosk custom entry (`source = "KIOSK"`), with isolated `@AfterEach` cleanup.
- `src/test/java/bar/app/drinks/DrinkEntryValidationAndRulesTest.java` - Unit assertion for `negative_custom_entry_not_allowed`.
