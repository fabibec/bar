package bar.app.user.entity;

import bar.app.common.AppException;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.regex.Pattern;

public final class UserValidation {

  private static final Pattern AVATAR_COLOR_PATTERN = Pattern.compile("^#[0-9A-Fa-f]{6}$");
  private static final Pattern USERNAME_PATTERN = Pattern.compile("^[a-zA-Z0-9._-]{2,64}$");
  private static final Pattern EMAIL_PATTERN =
      Pattern.compile("^[^\\s@<>\"'\\r\\n]+@[^\\s@<>\"'\\r\\n]+\\.[^\\s@<>\"'\\r\\n]{2,}$");
  private static final Pattern POSITIVE_ID_PATTERN = Pattern.compile("^[1-9][0-9]{0,18}$");

  private static final int MAX_DISPLAY_NAME_LENGTH = 80;
  private static final int MAX_EMAIL_LENGTH = 254;
  private static final int MAX_ROLES_PER_REQUEST = 16;

  private UserValidation() {}

  public static String validateAvatarColor(String color) {
    if (color == null || !AVATAR_COLOR_PATTERN.matcher(color).matches()) {
      throw AppException.badRequest(
          "invalid_avatar_color", "Avatarfarbe muss ein 6-stelliger Hex-Code wie #3B82F6 sein");
    }
    return color;
  }

  public static String validateDisplayName(String displayName) {
    if (displayName == null) {
      throw AppException.badRequest("invalid_display_name", "Anzeigename ist erforderlich");
    }
    if (containsControlChars(displayName)) {
      throw AppException.badRequest(
          "invalid_display_name", "Anzeigename darf keine Steuerzeichen enthalten");
    }
    String trimmed = displayName.trim();
    if (trimmed.isEmpty() || trimmed.length() > MAX_DISPLAY_NAME_LENGTH) {
      throw AppException.badRequest(
          "invalid_display_name",
          "Anzeigename muss zwischen 1 und " + MAX_DISPLAY_NAME_LENGTH + " Zeichen lang sein");
    }
    return trimmed;
  }

  public static String validateUsername(String username) {
    if (username == null || !USERNAME_PATTERN.matcher(username).matches()) {
      throw AppException.badRequest(
          "invalid_username",
          "Benutzername muss 2 bis 64 Zeichen lang sein und darf nur Buchstaben, Ziffern, Punkt, Unterstrich oder Bindestrich enthalten");
    }
    return username;
  }

  public static String validateEmail(String email) {
    if (email == null || email.isEmpty()) {
      throw AppException.badRequest("invalid_email", "E-Mail-Adresse ist ungültig");
    }
    if (email.length() > MAX_EMAIL_LENGTH
        || containsControlChars(email)
        || !EMAIL_PATTERN.matcher(email).matches()) {
      throw AppException.badRequest("invalid_email", "E-Mail-Adresse ist ungültig");
    }
    return email;
  }

  public static Set<String> validateRoles(List<String> rawRoles) {
    if (rawRoles == null || rawRoles.isEmpty()) {
      throw AppException.badRequest("invalid_roles", "Mindestens eine Rolle ist erforderlich");
    }
    if (rawRoles.size() > MAX_ROLES_PER_REQUEST) {
      throw AppException.badRequest("invalid_roles", "Zu viele Rollen angegeben");
    }
    Set<String> normalized = new LinkedHashSet<>();
    for (String raw : rawRoles) {
      normalized.add(Role.fromString(raw).value());
    }
    return normalized;
  }

  public static Long parsePositiveUserId(String raw) {
    if (raw == null || !POSITIVE_ID_PATTERN.matcher(raw).matches()) {
      throw AppException.badRequest(
          "invalid_user_id", "Benutzer-ID muss eine positive Ganzzahl sein");
    }
    try {
      return Long.parseLong(raw);
    } catch (NumberFormatException ex) {
      throw AppException.badRequest(
          "invalid_user_id", "Benutzer-ID muss eine positive Ganzzahl sein");
    }
  }

  public static Long requirePositiveUserId(Long id) {
    if (id == null || id <= 0) {
      throw AppException.badRequest(
          "invalid_user_id", "Benutzer-ID muss eine positive Ganzzahl sein");
    }
    return id;
  }

  private static boolean containsControlChars(String value) {
    for (int i = 0; i < value.length(); i++) {
      char ch = value.charAt(i);
      if (ch < 0x20 || ch == 0x7F) {
        return true;
      }
    }
    return false;
  }
}
