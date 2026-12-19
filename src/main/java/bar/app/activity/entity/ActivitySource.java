package bar.app.activity.entity;

import bar.app.common.AppException;
import java.util.Locale;
import java.util.Map;

public enum ActivitySource {
  APP,
  KIOSK,
  SYSTEM;

  private static final int MAX_LENGTH = 16;

  private static final Map<String, ActivitySource> BY_NAME =
      Map.of(
          APP.name(), APP,
          KIOSK.name(), KIOSK,
          SYSTEM.name(), SYSTEM);

  public static ActivitySource fromString(String raw) {
    if (raw == null || raw.isEmpty() || raw.length() > MAX_LENGTH) {
      throw AppException.badRequest("invalid_source", "Source must be one of APP, KIOSK, SYSTEM");
    }
    ActivitySource source = BY_NAME.get(raw.toUpperCase(Locale.ROOT));
    if (source == null) {
      throw AppException.badRequest("invalid_source", "Source must be one of APP, KIOSK, SYSTEM");
    }
    return source;
  }
}
