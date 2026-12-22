package bar.app.drinks.service;

import bar.app.common.AppException;
import bar.app.drinks.dto.CatalogRequests.CategoryRequest;
import bar.app.drinks.dto.CatalogRequests.DrinkRequest;
import java.util.regex.Pattern;

public final class CatalogValidation {

  public static final int MAX_CATEGORY_NAME_LENGTH = 40;
  public static final int MAX_DRINK_NAME_LENGTH = 60;
  public static final int MAX_ICON_LENGTH = 32;
  public static final int MIN_PRICE_CENTS = 1;
  public static final int MAX_PRICE_CENTS = 100_000;
  public static final int MIN_SORT_ORDER = -10_000;
  public static final int MAX_SORT_ORDER = 10_000;

  private static final Pattern HEX_COLOR_PATTERN = Pattern.compile("^#[0-9A-Fa-f]{6}$");

  private CatalogValidation() {}

  public record ValidatedCategory(String name, String color, int sortOrder) {}

  public record ValidatedDrink(
      Long categoryId,
      String name,
      int priceCents,
      String icon,
      Boolean active,
      Integer sortOrder) {}

  public static ValidatedCategory validateCategory(CategoryRequest request) {
    if (request == null) {
      throw AppException.badRequest("invalid_category", "Kategoriedaten sind erforderlich");
    }
    String name =
        validateName(
            request.name(), MAX_CATEGORY_NAME_LENGTH, "invalid_category_name", "Kategoriename");
    if (request.color() == null || !HEX_COLOR_PATTERN.matcher(request.color()).matches()) {
      throw AppException.badRequest(
          "invalid_color", "Kategoriefarbe muss ein 6-stelliger Hex-Code wie #007AFF sein");
    }
    int sortOrder = request.sortOrder() == null ? 0 : validateSortOrder(request.sortOrder());
    return new ValidatedCategory(name, request.color(), sortOrder);
  }

  public static ValidatedDrink validateDrink(DrinkRequest request, boolean isCreate) {
    if (request == null) {
      throw AppException.badRequest("invalid_drink", "Getränkedaten sind erforderlich");
    }
    Long categoryId = request.categoryId();
    if (categoryId != null && categoryId <= 0) {
      throw AppException.badRequest("invalid_category_id", "Kategorie-ID muss positiv sein");
    }
    String name =
        validateName(request.name(), MAX_DRINK_NAME_LENGTH, "invalid_drink_name", "Getränkename");
    int priceCents = validatePriceCents(request.priceCents());
    String icon = validateIcon(request.icon());
    Boolean active =
        isCreate ? (request.active() == null ? Boolean.TRUE : request.active()) : request.active();
    Integer sortOrder =
        isCreate
            ? (request.sortOrder() == null ? 0 : validateSortOrder(request.sortOrder()))
            : (request.sortOrder() == null ? null : validateSortOrder(request.sortOrder()));
    return new ValidatedDrink(categoryId, name, priceCents, icon, active, sortOrder);
  }

  public static int validatePriceCents(Integer priceCents) {
    if (priceCents == null || priceCents < MIN_PRICE_CENTS || priceCents > MAX_PRICE_CENTS) {
      throw AppException.badRequest(
          "invalid_price",
          "Preis (Cent) muss zwischen " + MIN_PRICE_CENTS + " und " + MAX_PRICE_CENTS + " liegen");
    }
    return priceCents;
  }

  public static Long requirePositiveId(Long id, String code, String label) {
    if (id == null || id <= 0) {
      throw AppException.badRequest(code, label + " muss eine positive Ganzzahl sein");
    }
    return id;
  }

  private static String validateName(String raw, int maxLength, String errorCode, String label) {
    if (raw == null) {
      throw AppException.badRequest(errorCode, label + " ist erforderlich");
    }
    if (containsControlChars(raw)) {
      throw AppException.badRequest(errorCode, label + " darf keine Steuerzeichen enthalten");
    }
    String trimmed = raw.trim();
    if (trimmed.isEmpty() || trimmed.length() > maxLength) {
      throw AppException.badRequest(
          errorCode, label + " muss zwischen 1 und " + maxLength + " Zeichen lang sein");
    }
    return trimmed;
  }

  private static String validateIcon(String raw) {
    if (raw == null) {
      return null;
    }
    if (containsControlChars(raw)) {
      throw AppException.badRequest("invalid_icon", "Icon darf keine Steuerzeichen enthalten");
    }
    String trimmed = raw.trim();
    if (trimmed.isEmpty()) {
      return null;
    }
    if (trimmed.length() > MAX_ICON_LENGTH) {
      throw AppException.badRequest(
          "invalid_icon", "Icon darf höchstens " + MAX_ICON_LENGTH + " Zeichen lang sein");
    }
    return trimmed;
  }

  private static int validateSortOrder(int sortOrder) {
    if (sortOrder < MIN_SORT_ORDER || sortOrder > MAX_SORT_ORDER) {
      throw AppException.badRequest(
          "invalid_sort_order",
          "Sortierung muss zwischen " + MIN_SORT_ORDER + " und " + MAX_SORT_ORDER + " liegen");
    }
    return sortOrder;
  }

  static boolean containsControlChars(String value) {
    for (int i = 0; i < value.length(); i++) {
      char ch = value.charAt(i);
      if (ch < 0x20 || ch == 0x7F) {
        return true;
      }
    }
    return false;
  }
}
