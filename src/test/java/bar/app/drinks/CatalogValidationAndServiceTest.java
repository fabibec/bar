package bar.app.drinks;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import bar.app.common.AppException;
import bar.app.drinks.dto.CatalogRequests.CategoryRequest;
import bar.app.drinks.dto.CatalogRequests.DrinkRequest;
import bar.app.drinks.service.CatalogValidation;
import bar.app.drinks.service.CatalogValidation.ValidatedCategory;
import bar.app.drinks.service.CatalogValidation.ValidatedDrink;
import jakarta.ws.rs.core.Response;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

class CatalogValidationAndServiceTest {

  @Test
  void acceptsValidCategory() {
    ValidatedCategory result =
        CatalogValidation.validateCategory(new CategoryRequest("  Bier  ", "#FF9500", 10));
    assertEquals("Bier", result.name());
    assertEquals("#FF9500", result.color());
    assertEquals(10, result.sortOrder());
  }

  @Test
  void defaultsCategorySortOrderToZeroWhenOmitted() {
    ValidatedCategory result =
        CatalogValidation.validateCategory(new CategoryRequest("Softdrinks", "#007aff", null));
    assertEquals(0, result.sortOrder());
    assertEquals("#007aff", result.color());
  }

  @ParameterizedTest
  @ValueSource(strings = {"", "   ", "\t", "a\nb", "a\u0000b", "a\u007Fb"})
  void rejectsInvalidCategoryName(String badName) {
    AppException ex =
        assertThrows(
            AppException.class,
            () -> CatalogValidation.validateCategory(new CategoryRequest(badName, "#007AFF", 0)));
    assertEquals(Response.Status.BAD_REQUEST, ex.status());
    assertEquals("invalid_category_name", ex.code());
  }

  @Test
  void rejectsCategoryNameOver40CharsAndAcceptsExact40() {
    String exact40 = "A".repeat(40);
    assertEquals(
        exact40,
        CatalogValidation.validateCategory(new CategoryRequest(exact40, "#007AFF", 0)).name());

    String over40 = "A".repeat(41);
    AppException ex =
        assertThrows(
            AppException.class,
            () -> CatalogValidation.validateCategory(new CategoryRequest(over40, "#007AFF", 0)));
    assertEquals(Response.Status.BAD_REQUEST, ex.status());
  }

  @ParameterizedTest
  @ValueSource(
      strings = {"", "red", "#FFF", "#12345", "#1234567", "#GGGGGG", "007AFF", "#007AFF\n"})
  void rejectsInvalidCategoryHexColor(String badColor) {
    AppException ex =
        assertThrows(
            AppException.class,
            () -> CatalogValidation.validateCategory(new CategoryRequest("Bier", badColor, 0)));
    assertEquals(Response.Status.BAD_REQUEST, ex.status());
    assertEquals("invalid_color", ex.code());
  }

  @Test
  void rejectsNullCategoryRequestAndNullColor() {
    assertThrows(AppException.class, () -> CatalogValidation.validateCategory(null));
    assertThrows(
        AppException.class,
        () -> CatalogValidation.validateCategory(new CategoryRequest("Bier", null, 0)));
  }

  @Test
  void acceptsValidDrinkWithBoundaries() {
    ValidatedDrink min =
        CatalogValidation.validateDrink(
            new DrinkRequest(1L, "  Wasser ", 1, "  water_drop ", true, 5), true);
    assertEquals(1L, min.categoryId());
    assertEquals("Wasser", min.name());
    assertEquals(1, min.priceCents());
    assertEquals("water_drop", min.icon());
    assertTrue(min.active());
    assertEquals(5, min.sortOrder());

    ValidatedDrink max =
        CatalogValidation.validateDrink(
            new DrinkRequest(null, "B".repeat(60), 100_000, "   ", null, null), true);
    assertNull(max.categoryId());
    assertEquals(100_000, max.priceCents());
    assertNull(max.icon());
    assertTrue(max.active());
    assertEquals(0, max.sortOrder());
  }

  @ParameterizedTest
  @ValueSource(ints = {0, -1, -250, 100_001, Integer.MIN_VALUE, Integer.MAX_VALUE})
  void rejectsOutOfRangeDrinkPrice(int badPrice) {
    AppException ex =
        assertThrows(
            AppException.class,
            () ->
                CatalogValidation.validateDrink(
                    new DrinkRequest(1L, "Helles", badPrice, "sports_bar", true, 0), true));
    assertEquals(Response.Status.BAD_REQUEST, ex.status());
    assertEquals("invalid_price", ex.code());
  }

  @Test
  void rejectsMissingDrinkPriceOrNameOrOversizedFields() {
    assertThrows(AppException.class, () -> CatalogValidation.validateDrink(null, true));
    assertThrows(
        AppException.class,
        () ->
            CatalogValidation.validateDrink(
                new DrinkRequest(null, "Helles", null, null, true, 0), true));
    assertThrows(
        AppException.class,
        () ->
            CatalogValidation.validateDrink(
                new DrinkRequest(null, "   ", 200, null, true, 0), true));
    assertThrows(
        AppException.class,
        () ->
            CatalogValidation.validateDrink(
                new DrinkRequest(null, "X".repeat(61), 200, null, true, 0), true));
    assertThrows(
        AppException.class,
        () ->
            CatalogValidation.validateDrink(
                new DrinkRequest(null, "Helles\u0000", 200, null, true, 0), true));
    assertThrows(
        AppException.class,
        () ->
            CatalogValidation.validateDrink(
                new DrinkRequest(null, "Helles", 200, "i".repeat(33), true, 0), true));
    assertThrows(
        AppException.class,
        () ->
            CatalogValidation.validateDrink(
                new DrinkRequest(null, "Helles", 200, "bad\nicon", true, 0), true));
    assertThrows(
        AppException.class,
        () ->
            CatalogValidation.validateDrink(
                new DrinkRequest(0L, "Helles", 200, null, true, 0), true));
    assertThrows(
        AppException.class,
        () ->
            CatalogValidation.validateDrink(
                new DrinkRequest(-5L, "Helles", 200, null, true, 0), true));
  }
}
