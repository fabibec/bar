package bar.app.drinks.service;

import bar.app.common.AppException;
import bar.app.drinks.dto.DrinkEntryRequests.CreateDrinkEntryRequest;
import bar.app.drinks.entity.DrinkEntry;
import bar.app.user.entity.AppUser;
import bar.app.user.entity.Role;
import java.time.Duration;
import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.Locale;

public final class DrinkEntryValidation {

  public static final int MIN_QUANTITY = -20;
  public static final int MAX_QUANTITY = 20;
  public static final int MAX_CUSTOM_LABEL_LENGTH = 80;
  public static final int MAX_NOTE_LENGTH = 200;
  public static final int DEFAULT_LIST_LIMIT = 100;
  public static final int MIN_LIMIT = 1;
  public static final int MAX_LIMIT = 200;
  public static final Duration UNDO_GRACE_WINDOW = Duration.ofMinutes(15);

  private DrinkEntryValidation() {}

  public record ValidatedEntryInput(
      Long targetUserId,
      Long drinkId,
      int quantity,
      String source,
      String note,
      String customLabel,
      Integer customPriceCents) {}

  public static ValidatedEntryInput validateCreateRequest(
      CreateDrinkEntryRequest request, AppUser caller) {
    if (request == null) {
      throw AppException.badRequest("invalid_entry", "Entry payload is required");
    }
    if (caller == null) {
      throw AppException.unauthorized("unauthorized", "Authentication required");
    }

    Long targetUserId =
        CatalogValidation.requirePositiveId(
            request.targetUserId(), "invalid_target_user", "targetUserId");

    int quantity = request.quantity() == null ? 1 : request.quantity();
    if (quantity == 0 || quantity < MIN_QUANTITY || quantity > MAX_QUANTITY) {
      throw AppException.badRequest(
          "invalid_quantity",
          "quantity must be between " + MIN_QUANTITY + " and " + MAX_QUANTITY + " and non-zero");
    }

    Long drinkId = request.drinkId();
    String customLabel = null;
    Integer customPriceCents = null;

    if (drinkId != null) {
      CatalogValidation.requirePositiveId(drinkId, "invalid_drink_id", "drinkId");
      if (request.customPriceCents() != null || request.customLabel() != null) {
        throw AppException.badRequest(
            "price_override_forbidden",
            "customLabel and customPriceCents are not allowed when drinkId is set");
      }
    } else {
      if (quantity < 0) {
        throw AppException.badRequest(
            "negative_custom_entry_not_allowed",
            "Freie Ausgaben müssen eine positive Anzahl haben");
      }
      customLabel = validateCustomLabel(request.customLabel());
      customPriceCents = CatalogValidation.validatePriceCents(request.customPriceCents());
    }

    String source = resolveSource(request.source(), caller);
    String note = sanitizeNote(request.note());

    return new ValidatedEntryInput(
        targetUserId, drinkId, quantity, source, note, customLabel, customPriceCents);
  }

  public static void validateTargetUser(AppUser target) {
    if (target == null) {
      throw AppException.notFound("target_user_not_found", "Target user not found");
    }
    if (!target.active) {
      throw AppException.badRequest("target_user_inactive", "Target user is deactivated");
    }
    if (!target.hasAnyRole(Role.DRINK_TARGET_ROLES)) {
      throw AppException.badRequest(
          "invalid_target_user", "Target user cannot receive drink entries");
    }
  }

  public static void assertCanDelete(AppUser caller, DrinkEntry entry, Instant now) {
    if (entry.invoiceId != null) {
      throw AppException.conflict("entry_already_billed", "Billed drink entries cannot be deleted");
    }
    if (caller.hasRole(Role.ADMIN) || caller.hasRole(Role.TREASURER)) {
      return;
    }
    if (caller.id != null && caller.id.equals(entry.targetUserId)) {
      return;
    }
    if (caller.id != null
        && caller.id.equals(entry.actorUserId)
        && entry.createdAt != null
        && Duration.between(entry.createdAt, now).compareTo(UNDO_GRACE_WINDOW) <= 0) {
      return;
    }
    throw AppException.forbidden(
        "entry_delete_forbidden", "You do not have permission to delete this entry");
  }

  public static String resolveSource(String rawSource, AppUser caller) {
    boolean forceKiosk =
        caller.hasRole(Role.KIOSK) && !caller.hasRole(Role.MEMBER) && !caller.hasRole(Role.ADMIN);
    if (forceKiosk) {
      return "KIOSK";
    }
    if (rawSource == null || rawSource.isBlank()) {
      return "APP";
    }
    String normalized = rawSource.trim().toUpperCase(Locale.ROOT);
    if (!"APP".equals(normalized) && !"KIOSK".equals(normalized)) {
      throw AppException.badRequest("invalid_source", "source must be APP or KIOSK");
    }
    return normalized;
  }

  public static String sanitizeNote(String rawNote) {
    if (rawNote == null) {
      return null;
    }
    StringBuilder sb = new StringBuilder(rawNote.length());
    for (int i = 0; i < rawNote.length(); i++) {
      char ch = rawNote.charAt(i);
      if (ch >= 0x20 && ch != 0x7F) {
        sb.append(ch);
      }
    }
    String cleaned = sb.toString().trim();
    if (cleaned.isEmpty()) {
      return null;
    }
    if (cleaned.length() > MAX_NOTE_LENGTH) {
      throw AppException.badRequest(
          "invalid_note", "note must be at most " + MAX_NOTE_LENGTH + " characters");
    }
    return cleaned;
  }

  public static int parseLimit(String rawLimit, int defaultLimit) {
    if (rawLimit == null || rawLimit.isBlank()) {
      return defaultLimit;
    }
    int parsed;
    try {
      parsed = Integer.parseInt(rawLimit.trim());
    } catch (NumberFormatException e) {
      throw AppException.badRequest("invalid_limit", "limit must be an integer");
    }
    if (parsed < MIN_LIMIT) {
      return MIN_LIMIT;
    }
    return Math.min(parsed, MAX_LIMIT);
  }

  public static Long parseOptionalPositiveId(String raw, String code, String paramName) {
    if (raw == null || raw.isBlank()) {
      return null;
    }
    try {
      long id = Long.parseLong(raw.trim());
      if (id <= 0) {
        throw AppException.badRequest(code, paramName + " must be a positive integer");
      }
      return id;
    } catch (NumberFormatException e) {
      throw AppException.badRequest(code, paramName + " must be a positive integer");
    }
  }

  public static Instant parseInstant(String raw, String paramName) {
    if (raw == null || raw.isBlank()) {
      return null;
    }
    try {
      return Instant.parse(raw.trim());
    } catch (DateTimeParseException e) {
      throw AppException.badRequest(
          "invalid_timestamp", paramName + " must be a valid ISO-8601 UTC timestamp");
    }
  }

  public static void validateDateRange(Instant from, Instant to) {
    if (from != null && to != null && from.isAfter(to)) {
      throw AppException.badRequest("invalid_date_range", "from must not be after to");
    }
  }

  private static String validateCustomLabel(String raw) {
    if (raw == null) {
      throw AppException.badRequest(
          "invalid_custom_label", "customLabel is required when drinkId is omitted");
    }
    if (CatalogValidation.containsControlChars(raw)) {
      throw AppException.badRequest(
          "invalid_custom_label", "customLabel must not contain control characters");
    }
    String trimmed = raw.trim();
    if (trimmed.isEmpty() || trimmed.length() > MAX_CUSTOM_LABEL_LENGTH) {
      throw AppException.badRequest(
          "invalid_custom_label",
          "customLabel must be between 1 and " + MAX_CUSTOM_LABEL_LENGTH + " characters");
    }
    return trimmed;
  }
}
