package bar.app.user.entity;

import bar.app.common.AppException;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

public enum Role {
  PENDING("pending"),
  MEMBER("member"),
  SMARTHOME("smarthome"),
  TREASURER("treasurer"),
  KIOSK("kiosk"),
  ADMIN("admin");

  public static final Set<String> DRINK_TARGET_ROLES =
      Set.of(MEMBER.value, TREASURER.value, SMARTHOME.value, ADMIN.value);

  public static final Set<String> BOOTSTRAP_ADMIN_ROLES =
      Set.of(ADMIN.value, MEMBER.value, SMARTHOME.value, TREASURER.value);

  private static final Map<String, Role> BY_VALUE =
      Map.of(
          PENDING.value, PENDING,
          MEMBER.value, MEMBER,
          SMARTHOME.value, SMARTHOME,
          TREASURER.value, TREASURER,
          KIOSK.value, KIOSK,
          ADMIN.value, ADMIN);

  private static final int MAX_ROLE_LENGTH = 32;

  private final String value;

  Role(String value) {
    this.value = value;
  }

  public String value() {
    return value;
  }

  public static Role fromString(String raw) {
    if (raw == null || raw.isEmpty() || raw.length() > MAX_ROLE_LENGTH) {
      throw AppException.badRequest("invalid_role", "Unbekannte Rolle");
    }
    Role role = BY_VALUE.get(raw.toLowerCase(Locale.ROOT));
    if (role == null) {
      throw AppException.badRequest("invalid_role", "Unbekannte Rolle");
    }
    return role;
  }

  public static boolean isKnownRole(String raw) {
    if (raw == null || raw.isEmpty() || raw.length() > MAX_ROLE_LENGTH) {
      return false;
    }
    return BY_VALUE.containsKey(raw.toLowerCase(Locale.ROOT));
  }
}
