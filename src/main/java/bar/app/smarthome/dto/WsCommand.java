package bar.app.smarthome.dto;

import bar.app.common.AppException;
import tools.jackson.core.JacksonException;
import tools.jackson.core.StreamReadFeature;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;

public record WsCommand(
    CommandType type,
    Boolean enabled,
    Double delta,
    Double targetTemperature,
    Double hysteresisC,
    Integer deltaHours,
    String shutdownTime) {

  public static final int MAX_COMMAND_BYTES = 1024;

  private static final ObjectMapper MAPPER =
      JsonMapper.builder().enable(StreamReadFeature.STRICT_DUPLICATE_DETECTION).build();

  public enum CommandType {
    TOGGLE,
    TURN_ON,
    TURN_OFF,
    SET_AUTO,
    ADJUST_TARGET,
    ADJUST_TIMER,
    SET_CONFIG
  }

  public static WsCommand parse(String rawJson) {
    if (rawJson == null || rawJson.isBlank()) {
      throw AppException.badRequest("empty_command", "Befehl ist leer");
    }
    if (rawJson.length() > MAX_COMMAND_BYTES) {
      throw AppException.badRequest("command_too_large", "Befehl ist zu groß");
    }
    final JsonNode root;
    try {
      root = MAPPER.readTree(rawJson);
    } catch (JacksonException e) {
      throw AppException.badRequest("malformed_command", "Befehl ist kein gültiges JSON");
    }
    if (root == null || !root.isObject() || !root.has("type") || !root.get("type").isString()) {
      throw AppException.badRequest(
          "missing_command_type", "Befehl muss das Feld 'type' enthalten");
    }

    final CommandType type;
    try {
      type = CommandType.valueOf(root.get("type").asString());
    } catch (IllegalArgumentException e) {
      throw AppException.badRequest("unknown_command_type", "Unbekannter Befehlstyp");
    }

    return switch (type) {
      case TOGGLE, TURN_ON, TURN_OFF -> new WsCommand(type, null, null, null, null, null, null);
      case SET_AUTO -> {
        if (!root.has("enabled") || !root.get("enabled").isBoolean()) {
          throw AppException.badRequest(
              "invalid_enabled", "SET_AUTO benötigt das boolesche Feld 'enabled'");
        }
        yield new WsCommand(type, root.get("enabled").booleanValue(), null, null, null, null, null);
      }
      case ADJUST_TARGET -> {
        Double delta = readOptionalFiniteDouble(root, "delta");
        Double value = readOptionalFiniteDouble(root, "value");
        if (delta == null && value == null) {
          throw AppException.badRequest(
              "invalid_target", "ADJUST_TARGET benötigt 'delta' oder 'value'");
        }
        if (delta != null) {
          HeatingRequests.validateDeltaTarget(delta);
        }
        if (value != null) {
          HeatingRequests.validateTarget(value);
        }
        yield new WsCommand(type, null, delta, value, null, null, null);
      }
      case ADJUST_TIMER -> {
        if (!root.has("deltaHours")
            || !root.get("deltaHours").isIntegralNumber()
            || !root.get("deltaHours").canConvertToInt()) {
          throw AppException.badRequest(
              "invalid_timer_delta", "ADJUST_TIMER benötigt die Ganzzahl 'deltaHours'");
        }
        int deltaHours = root.get("deltaHours").intValue();
        HeatingRequests.validateTimerDelta(deltaHours);
        yield new WsCommand(type, null, null, null, null, deltaHours, null);
      }
      case SET_CONFIG -> {
        Double target = readOptionalFiniteDouble(root, "targetTemperature");
        Double hyst = readOptionalFiniteDouble(root, "hysteresisC");
        String shutdown = null;
        if (root.has("shutdownTime") && !root.get("shutdownTime").isNull()) {
          if (!root.get("shutdownTime").isString()) {
            throw AppException.badRequest(
                "invalid_shutdown_time", "Abschaltzeit muss ein Text im Format HH:mm sein");
          }
          shutdown = root.get("shutdownTime").asString();
        }
        HeatingRequests.validateConfigUpdate(
            new HeatingRequests.UpdateConfigRequest(target, hyst, shutdown));
        yield new WsCommand(type, null, null, target, hyst, null, shutdown);
      }
    };
  }

  private static Double readOptionalFiniteDouble(JsonNode root, String field) {
    if (!root.has(field) || root.get(field).isNull()) {
      return null;
    }
    JsonNode node = root.get(field);
    if (!node.isNumber()) {
      throw AppException.badRequest("invalid_number", "Field '" + field + "' muss eine Zahl sein");
    }
    double val = node.doubleValue();
    if (!Double.isFinite(val)) {
      throw AppException.badRequest("invalid_number", "Field '" + field + "' muss endlich sein");
    }
    return val;
  }
}
