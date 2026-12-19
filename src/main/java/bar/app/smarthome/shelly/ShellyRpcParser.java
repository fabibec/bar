package bar.app.smarthome.shelly;

import java.nio.charset.StandardCharsets;
import java.util.Iterator;
import java.util.Map;
import tools.jackson.core.JacksonException;
import tools.jackson.core.StreamReadFeature;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;

/** Pure, zero-I/O Shelly Gen4 WebSocket RPC builder and strict boundary parser. */
public final class ShellyRpcParser {

  public static final int MAX_FRAME_BYTES = 16_384;
  public static final int MAX_JSON_DEPTH = 12;
  public static final int MAX_SWITCH_ID = 3;

  public static final double MIN_TEMP_C = -40.0;
  public static final double MAX_TEMP_C = 80.0;
  public static final double MIN_PCT = 0.0;
  public static final double MAX_PCT = 100.0;

  private static final int BTHOME_OBJ_BATTERY = 1;
  private static final int BTHOME_OBJ_TEMP = 2;
  private static final int BTHOME_OBJ_HUMIDITY = 3;
  private static final int BTHOME_OBJ_HUMIDITY_ALT = 46;
  private static final int BTHOME_OBJ_TEMP_ALT = 69;

  private static final ObjectMapper MAPPER =
      JsonMapper.builder().enable(StreamReadFeature.STRICT_DUPLICATE_DETECTION).build();

  private ShellyRpcParser() {}

  public enum ParseStatus {
    OK,
    EMPTY_BODY,
    PAYLOAD_TOO_LARGE,
    MALFORMED_JSON,
    DEPTH_EXCEEDED,
    DEVICE_RPC_ERROR,
    INVALID_FIELD_TYPE,
    MISSING_FIELD
  }

  public record ParseResult(
      ParseStatus status,
      Integer reqId,
      Boolean wasOn,
      Boolean relayOn,
      Double temperatureC,
      Double humidityPct,
      Double batteryPct,
      BthomeSensorMap sensorMap) {

    public static ParseResult error(ParseStatus status, Integer reqId, BthomeSensorMap sensorMap) {
      return new ParseResult(status, reqId, null, null, null, null, null, sensorMap);
    }
  }

  public static boolean isValidIpv4(String ip) {
    if (ip == null) {
      return false;
    }
    int len = ip.length();
    if (len < 7 || len > 15) {
      return false;
    }
    if ("0.0.0.0".equals(ip) || "255.255.255.255".equals(ip)) {
      return false;
    }
    int octets = 0;
    int pos = 0;
    while (pos < len) {
      if (octets >= 4) {
        return false;
      }
      int start = pos;
      int value = 0;
      while (pos < len && ip.charAt(pos) != '.') {
        char ch = ip.charAt(pos);
        if (ch < '0' || ch > '9') {
          return false;
        }
        value = value * 10 + (ch - '0');
        if (value > 255) {
          return false;
        }
        pos++;
      }
      int digits = pos - start;
      if (digits == 0 || digits > 3) {
        return false;
      }
      if (digits > 1 && ip.charAt(start) == '0') {
        return false;
      }
      octets++;
      if (pos < len) {
        if (ip.charAt(pos) != '.' || octets == 4) {
          return false;
        }
        pos++;
        if (pos == len) {
          return false;
        }
      }
    }
    return octets == 4;
  }

  public static String buildWsRpcUrl(String ip) {
    if (!isValidIpv4(ip)) {
      throw new IllegalArgumentException("Invalid IPv4 address for Shelly WebSocket");
    }
    return "ws://" + ip + "/rpc";
  }

  public static String buildGetStatus(int reqId) {
    return "{\"id\":" + reqId + ",\"src\":\"bar-backend\",\"method\":\"Shelly.GetStatus\"}";
  }

  public static String buildGetComponents(int reqId) {
    return "{\"id\":"
        + reqId
        + ",\"src\":\"bar-backend\",\"method\":\"Shelly.GetComponents\","
        + "\"params\":{\"dynamic_only\":true,\"include\":[\"config\",\"status\"]}}";
  }

  public static String buildSwitchSet(int reqId, int switchId, boolean on) {
    validateSwitchId(switchId);
    return "{\"id\":"
        + reqId
        + ",\"src\":\"bar-backend\",\"method\":\"Switch.Set\",\"params\":{\"id\":"
        + switchId
        + ",\"on\":"
        + on
        + "}}";
  }

  public static String buildSwitchToggle(int reqId, int switchId) {
    validateSwitchId(switchId);
    return "{\"id\":"
        + reqId
        + ",\"src\":\"bar-backend\",\"method\":\"Switch.Toggle\",\"params\":{\"id\":"
        + switchId
        + "}}";
  }

  private static void validateSwitchId(int switchId) {
    if (switchId < 0 || switchId > MAX_SWITCH_ID) {
      throw new IllegalArgumentException("Switch id out of bounds [0.." + MAX_SWITCH_ID + "]");
    }
  }

  public static ParseResult parseMessage(String rawJson, BthomeSensorMap currentMap) {
    BthomeSensorMap safeMap = currentMap != null ? currentMap : BthomeSensorMap.empty();
    if (rawJson == null || isWhitespaceOnly(rawJson)) {
      return ParseResult.error(ParseStatus.EMPTY_BODY, null, safeMap);
    }
    if (rawJson.getBytes(StandardCharsets.UTF_8).length > MAX_FRAME_BYTES) {
      return ParseResult.error(ParseStatus.PAYLOAD_TOO_LARGE, null, safeMap);
    }

    // Validate nesting depth and string/control-char integrity before binding to Jackson tree.
    ParseStatus preScan = preScanStructure(rawJson);
    if (preScan != ParseStatus.OK) {
      return ParseResult.error(preScan, null, safeMap);
    }

    final JsonNode root;
    try {
      root = MAPPER.readTree(rawJson);
    } catch (JacksonException e) {
      return ParseResult.error(ParseStatus.MALFORMED_JSON, null, safeMap);
    }
    if (root == null || !root.isObject()) {
      return ParseResult.error(ParseStatus.MALFORMED_JSON, null, safeMap);
    }

    Integer reqId = null;
    if (root.has("id")) {
      JsonNode idNode = root.get("id");
      if (!idNode.isIntegralNumber() || !idNode.canConvertToInt()) {
        return ParseResult.error(ParseStatus.INVALID_FIELD_TYPE, null, safeMap);
      }
      reqId = idNode.intValue();
    }

    if (root.has("error") && !root.get("error").isNull()) {
      return ParseResult.error(ParseStatus.DEVICE_RPC_ERROR, reqId, safeMap);
    }

    String method = null;
    if (root.has("method")) {
      JsonNode methodNode = root.get("method");
      if (!methodNode.isString()) {
        return ParseResult.error(ParseStatus.INVALID_FIELD_TYPE, reqId, safeMap);
      }
      method = methodNode.asString();
    }

    boolean hasResult = root.has("result") && !root.get("result").isNull();
    boolean hasParams = root.has("params") && !root.get("params").isNull();
    if (reqId == null && method == null && !hasResult && !hasParams) {
      return ParseResult.error(ParseStatus.MISSING_FIELD, null, safeMap);
    }

    Accumulator acc = new Accumulator(safeMap);
    if (hasResult) {
      JsonNode resultNode = root.get("result");
      if (!resultNode.isObject()) {
        return ParseResult.error(ParseStatus.INVALID_FIELD_TYPE, reqId, safeMap);
      }
      ParseStatus st = processContainer(resultNode, acc);
      if (st != ParseStatus.OK) {
        return ParseResult.error(st, reqId, safeMap);
      }
    }

    if (hasParams && ("NotifyStatus".equals(method) || "NotifyFullStatus".equals(method))) {
      JsonNode paramsNode = root.get("params");
      if (!paramsNode.isObject()) {
        return ParseResult.error(ParseStatus.INVALID_FIELD_TYPE, reqId, safeMap);
      }
      ParseStatus st = processContainer(paramsNode, acc);
      if (st != ParseStatus.OK) {
        return ParseResult.error(st, reqId, safeMap);
      }
    }

    return new ParseResult(
        ParseStatus.OK,
        reqId,
        acc.wasOn,
        acc.relayOn,
        acc.temperatureC,
        acc.humidityPct,
        acc.batteryPct,
        acc.sensorMap);
  }

  private static ParseStatus processContainer(JsonNode container, Accumulator acc) {
    if (container.has("was_on")) {
      JsonNode wasOnNode = container.get("was_on");
      if (!wasOnNode.isBoolean()) {
        return ParseStatus.INVALID_FIELD_TYPE;
      }
      boolean wasOn = wasOnNode.booleanValue();
      acc.wasOn = wasOn;
      acc.relayOn = !wasOn;
    }

    if (container.has("components")) {
      JsonNode componentsNode = container.get("components");
      if (!componentsNode.isArray()) {
        return ParseStatus.INVALID_FIELD_TYPE;
      }
      for (JsonNode entry : componentsNode) {
        ParseStatus st = processComponentEntry(entry, acc);
        if (st != ParseStatus.OK) {
          return st;
        }
      }
    }

    Iterator<Map.Entry<String, JsonNode>> fields = container.properties().iterator();
    while (fields.hasNext()) {
      Map.Entry<String, JsonNode> field = fields.next();
      String key = field.getKey();
      JsonNode val = field.getValue();
      if ("was_on".equals(key) || "components".equals(key) || !val.isObject()) {
        continue;
      }
      ParseStatus st = processComponentStatus(key, val, acc);
      if (st != ParseStatus.OK) {
        return st;
      }
    }
    return ParseStatus.OK;
  }

  private static ParseStatus processComponentEntry(JsonNode entry, Accumulator acc) {
    if (!entry.isObject()) {
      return ParseStatus.INVALID_FIELD_TYPE;
    }
    if (!entry.has("key")) {
      return ParseStatus.OK;
    }
    JsonNode keyNode = entry.get("key");
    if (!keyNode.isString()) {
      return ParseStatus.INVALID_FIELD_TYPE;
    }
    String key = keyNode.asString();
    JsonNode status =
        entry.has("status") && entry.get("status").isObject() ? entry.get("status") : null;

    if ("switch:0".equals(key)) {
      return status != null ? readSwitchOutput(status, acc) : ParseStatus.OK;
    }

    if (key.startsWith("bthomesensor:")) {
      JsonNode config = entry.has("config") ? entry.get("config") : null;
      if (config != null && config.isObject() && config.has("obj_id")) {
        JsonNode objIdNode = config.get("obj_id");
        if (!objIdNode.isIntegralNumber() || !objIdNode.canConvertToInt()) {
          return ParseStatus.INVALID_FIELD_TYPE;
        }
        int objId = objIdNode.intValue();
        if (objId == BTHOME_OBJ_TEMP || objId == BTHOME_OBJ_TEMP_ALT) {
          acc.sensorMap = acc.sensorMap.withTemperatureKey(key);
          if (status != null) {
            return readTempValue(status, acc);
          }
        } else if (objId == BTHOME_OBJ_HUMIDITY || objId == BTHOME_OBJ_HUMIDITY_ALT) {
          acc.sensorMap = acc.sensorMap.withHumidityKey(key);
          if (status != null) {
            return readHumidityValue(status, acc);
          }
        } else if (objId == BTHOME_OBJ_BATTERY) {
          acc.sensorMap = acc.sensorMap.withBatteryKey(key);
          if (status != null) {
            return readBatterySensorValue(status, acc);
          }
        }
      }
      return ParseStatus.OK;
    }

    if (key.startsWith("bthomedevice:") && status != null) {
      return readDeviceBattery(status, acc);
    }
    return ParseStatus.OK;
  }

  private static ParseStatus processComponentStatus(String key, JsonNode status, Accumulator acc) {
    if ("switch:0".equals(key)) {
      return readSwitchOutput(status, acc);
    }
    if (key.equals(acc.sensorMap.temperatureKey())) {
      return readTempValue(status, acc);
    }
    if (key.equals(acc.sensorMap.humidityKey())) {
      return readHumidityValue(status, acc);
    }
    if (key.equals(acc.sensorMap.batteryKey())) {
      return readBatterySensorValue(status, acc);
    }
    if (key.startsWith("bthomedevice:")) {
      return readDeviceBattery(status, acc);
    }
    return ParseStatus.OK;
  }

  private static ParseStatus readSwitchOutput(JsonNode status, Accumulator acc) {
    if (!status.has("output")) {
      return ParseStatus.OK;
    }
    JsonNode outputNode = status.get("output");
    if (!outputNode.isBoolean()) {
      return ParseStatus.INVALID_FIELD_TYPE;
    }
    acc.relayOn = outputNode.booleanValue();
    return ParseStatus.OK;
  }

  private static ParseStatus readTempValue(JsonNode status, Accumulator acc) {
    if (!status.has("value") || status.get("value").isNull()) {
      return ParseStatus.OK;
    }
    JsonNode valNode = status.get("value");
    if (!valNode.isNumber()) {
      return ParseStatus.INVALID_FIELD_TYPE;
    }
    double v = valNode.doubleValue();
    if (Double.isFinite(v) && v >= MIN_TEMP_C && v <= MAX_TEMP_C) {
      acc.temperatureC = v;
    }
    return ParseStatus.OK;
  }

  private static ParseStatus readHumidityValue(JsonNode status, Accumulator acc) {
    if (!status.has("value") || status.get("value").isNull()) {
      return ParseStatus.OK;
    }
    JsonNode valNode = status.get("value");
    if (!valNode.isNumber()) {
      return ParseStatus.INVALID_FIELD_TYPE;
    }
    double v = valNode.doubleValue();
    if (Double.isFinite(v) && v >= MIN_PCT && v <= MAX_PCT) {
      acc.humidityPct = v;
    }
    return ParseStatus.OK;
  }

  private static ParseStatus readBatterySensorValue(JsonNode status, Accumulator acc) {
    if (!status.has("value") || status.get("value").isNull()) {
      return ParseStatus.OK;
    }
    JsonNode valNode = status.get("value");
    if (!valNode.isNumber()) {
      return ParseStatus.INVALID_FIELD_TYPE;
    }
    double v = valNode.doubleValue();
    if (Double.isFinite(v) && v >= MIN_PCT && v <= MAX_PCT) {
      acc.batteryPct = v;
      acc.batteryFromSensor = true;
    }
    return ParseStatus.OK;
  }

  private static ParseStatus readDeviceBattery(JsonNode status, Accumulator acc) {
    if (!status.has("battery") || status.get("battery").isNull()) {
      return ParseStatus.OK;
    }
    JsonNode batNode = status.get("battery");
    if (!batNode.isNumber()) {
      return ParseStatus.INVALID_FIELD_TYPE;
    }
    double v = batNode.doubleValue();
    if (!acc.batteryFromSensor && Double.isFinite(v) && v >= MIN_PCT && v <= MAX_PCT) {
      acc.batteryPct = v;
    }
    return ParseStatus.OK;
  }

  private static boolean isWhitespaceOnly(String s) {
    for (int i = 0; i < s.length(); i++) {
      char ch = s.charAt(i);
      if (ch != ' ' && ch != '\t' && ch != '\r' && ch != '\n') {
        return false;
      }
    }
    return true;
  }

  private static ParseStatus preScanStructure(String raw) {
    int depth = 0;
    boolean inString = false;
    boolean escaped = false;
    int len = raw.length();

    int first = 0;
    while (first < len && isJsonWs(raw.charAt(first))) {
      first++;
    }
    if (first >= len || raw.charAt(first) != '{') {
      return ParseStatus.MALFORMED_JSON;
    }

    int i = first;
    for (; i < len; i++) {
      char ch = raw.charAt(i);
      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch == '\\') {
          escaped = true;
        } else if (ch == '"') {
          inString = false;
        } else if (ch < 0x20) {
          return ParseStatus.MALFORMED_JSON;
        }
        continue;
      }

      if (ch == '"') {
        inString = true;
      } else if (ch == '{' || ch == '[') {
        depth++;
        if (depth > MAX_JSON_DEPTH) {
          return ParseStatus.DEPTH_EXCEEDED;
        }
      } else if (ch == '}' || ch == ']') {
        depth--;
        if (depth < 0) {
          return ParseStatus.MALFORMED_JSON;
        }
        if (depth == 0) {
          i++;
          break;
        }
      }
    }

    if (inString || depth != 0) {
      return ParseStatus.MALFORMED_JSON;
    }
    while (i < len) {
      if (!isJsonWs(raw.charAt(i))) {
        return ParseStatus.MALFORMED_JSON;
      }
      i++;
    }
    return ParseStatus.OK;
  }

  private static boolean isJsonWs(char ch) {
    return ch == ' ' || ch == '\t' || ch == '\r' || ch == '\n';
  }

  private static final class Accumulator {
    BthomeSensorMap sensorMap;
    Boolean wasOn;
    Boolean relayOn;
    Double temperatureC;
    Double humidityPct;
    Double batteryPct;
    boolean batteryFromSensor;

    Accumulator(BthomeSensorMap sensorMap) {
      this.sensorMap = sensorMap;
    }
  }
}
