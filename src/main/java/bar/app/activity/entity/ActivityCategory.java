package bar.app.activity.entity;

import bar.app.common.AppException;
import java.util.Locale;
import java.util.Map;

public enum ActivityCategory {
  DRINK,
  INVOICE,
  PAYMENT,
  HEATING,
  USER,
  SYSTEM;

  private static final int MAX_LENGTH = 16;

  private static final Map<String, ActivityCategory> BY_NAME =
      Map.of(
          DRINK.name(), DRINK,
          INVOICE.name(), INVOICE,
          PAYMENT.name(), PAYMENT,
          HEATING.name(), HEATING,
          USER.name(), USER,
          SYSTEM.name(), SYSTEM);

  public static ActivityCategory fromString(String raw) {
    if (raw == null || raw.isEmpty() || raw.length() > MAX_LENGTH) {
      throw AppException.badRequest(
          "invalid_activity_category",
          "Kategorie muss DRINK, INVOICE, PAYMENT, HEATING, USER oder SYSTEM sein");
    }
    ActivityCategory category = BY_NAME.get(raw.toUpperCase(Locale.ROOT));
    if (category == null) {
      throw AppException.badRequest(
          "invalid_activity_category",
          "Kategorie muss DRINK, INVOICE, PAYMENT, HEATING, USER oder SYSTEM sein");
    }
    return category;
  }

  public static ActivityCategory parseOptional(String raw) {
    if (raw == null || raw.isBlank()) {
      return null;
    }
    return fromString(raw.trim());
  }
}
