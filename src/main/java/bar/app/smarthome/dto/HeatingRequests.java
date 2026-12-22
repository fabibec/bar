package bar.app.smarthome.dto;

import bar.app.common.AppException;
import bar.app.smarthome.heating.HeatingController;
import java.util.regex.Pattern;

public final class HeatingRequests {

  public static final Pattern SHUTDOWN_TIME_PATTERN =
      Pattern.compile("^([01]\\d|2[0-3]):[0-5]\\d$");

  public static final int MAX_TIMER_DELTA_HOURS = 12;
  public static final double MAX_TARGET_DELTA_C = 20.0;

  private HeatingRequests() {}

  public record UpdateConfigRequest(
      Double targetTemperature, Double hysteresisC, String shutdownTime) {}

  public record SetAutoRequest(Boolean enabled) {}

  public record TargetRequest(Double delta, Double value) {}

  public record TimerRequest(Integer deltaHours) {}

  public static boolean isValidShutdownTime(String value) {
    return value != null && SHUTDOWN_TIME_PATTERN.matcher(value).matches();
  }

  public static void validateTarget(Double target) {
    if (target == null
        || !Double.isFinite(target)
        || target < HeatingController.MIN_TARGET_C
        || target > HeatingController.MAX_TARGET_C) {
      throw AppException.badRequest(
          "invalid_target_temperature",
          "Zieltemperatur muss zwischen "
              + HeatingController.MIN_TARGET_C
              + " und "
              + HeatingController.MAX_TARGET_C
              + " °C liegen");
    }
  }

  public static void validateHysteresis(Double hysteresisC) {
    if (hysteresisC == null
        || !Double.isFinite(hysteresisC)
        || hysteresisC < HeatingController.MIN_HYSTERESIS_C
        || hysteresisC > HeatingController.MAX_HYSTERESIS_C) {
      throw AppException.badRequest(
          "invalid_hysteresis",
          "Hysterese muss zwischen "
              + HeatingController.MIN_HYSTERESIS_C
              + " und "
              + HeatingController.MAX_HYSTERESIS_C
              + " °C liegen");
    }
  }

  public static void validateDeltaTarget(Double delta) {
    if (delta == null || !Double.isFinite(delta) || Math.abs(delta) > MAX_TARGET_DELTA_C) {
      throw AppException.badRequest(
          "invalid_target_delta", "Temperaturänderung muss zwischen -20 und 20 liegen");
    }
  }

  public static void validateTimerDelta(Integer deltaHours) {
    if (deltaHours == null || deltaHours == 0 || Math.abs(deltaHours) > MAX_TIMER_DELTA_HOURS) {
      throw AppException.badRequest(
          "invalid_timer_delta",
          "Timer-Änderung muss ungleich 0 sein und zwischen -"
              + MAX_TIMER_DELTA_HOURS
              + " und "
              + MAX_TIMER_DELTA_HOURS
              + " Stunden liegen");
    }
  }

  public static void validateShutdownTime(String shutdownTime) {
    if (!isValidShutdownTime(shutdownTime)) {
      throw AppException.badRequest(
          "invalid_shutdown_time", "Abschaltzeit muss im Format HH:mm sein (00:00 bis 23:59)");
    }
  }

  public static void validateConfigUpdate(UpdateConfigRequest req) {
    if (req == null) {
      throw AppException.badRequest("missing_body", "Anfragedaten sind erforderlich");
    }
    if (req.targetTemperature() == null
        && req.hysteresisC() == null
        && req.shutdownTime() == null) {
      throw AppException.badRequest(
          "empty_update", "Mindestens ein Einstellungsfeld ist erforderlich");
    }
    if (req.targetTemperature() != null) {
      validateTarget(req.targetTemperature());
    }
    if (req.hysteresisC() != null) {
      validateHysteresis(req.hysteresisC());
    }
    if (req.shutdownTime() != null) {
      validateShutdownTime(req.shutdownTime());
    }
  }
}
