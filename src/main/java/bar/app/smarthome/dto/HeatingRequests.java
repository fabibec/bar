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
          "Target temperature must be between "
              + HeatingController.MIN_TARGET_C
              + " and "
              + HeatingController.MAX_TARGET_C);
    }
  }

  public static void validateHysteresis(Double hysteresisC) {
    if (hysteresisC == null
        || !Double.isFinite(hysteresisC)
        || hysteresisC < HeatingController.MIN_HYSTERESIS_C
        || hysteresisC > HeatingController.MAX_HYSTERESIS_C) {
      throw AppException.badRequest(
          "invalid_hysteresis",
          "Hysteresis must be between "
              + HeatingController.MIN_HYSTERESIS_C
              + " and "
              + HeatingController.MAX_HYSTERESIS_C);
    }
  }

  public static void validateDeltaTarget(Double delta) {
    if (delta == null || !Double.isFinite(delta) || Math.abs(delta) > MAX_TARGET_DELTA_C) {
      throw AppException.badRequest(
          "invalid_target_delta", "Target delta must be a finite number in [-20, 20]");
    }
  }

  public static void validateTimerDelta(Integer deltaHours) {
    if (deltaHours == null || deltaHours == 0 || Math.abs(deltaHours) > MAX_TIMER_DELTA_HOURS) {
      throw AppException.badRequest(
          "invalid_timer_delta",
          "Timer deltaHours must be non-zero in [-"
              + MAX_TIMER_DELTA_HOURS
              + ", "
              + MAX_TIMER_DELTA_HOURS
              + "]");
    }
  }

  public static void validateShutdownTime(String shutdownTime) {
    if (!isValidShutdownTime(shutdownTime)) {
      throw AppException.badRequest(
          "invalid_shutdown_time", "shutdownTime must match HH:mm (00:00..23:59)");
    }
  }

  public static void validateConfigUpdate(UpdateConfigRequest req) {
    if (req == null) {
      throw AppException.badRequest("missing_body", "Request body is required");
    }
    if (req.targetTemperature() == null
        && req.hysteresisC() == null
        && req.shutdownTime() == null) {
      throw AppException.badRequest("empty_update", "At least one config field is required");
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
