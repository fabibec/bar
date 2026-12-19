package bar.app.smarthome.shelly;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import bar.app.smarthome.shelly.ShellyRpcParser.ParseResult;
import bar.app.smarthome.shelly.ShellyRpcParser.ParseStatus;
import java.nio.charset.StandardCharsets;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

class ShellyRpcParserTest {

  @ParameterizedTest
  @ValueSource(strings = {"192.168.1.1", "10.0.0.5", "172.16.254.1", "127.0.0.1", "1.2.3.4"})
  void validIpv4Accepted(String ip) {
    assertTrue(ShellyRpcParser.isValidIpv4(ip));
    assertEquals("ws://" + ip + "/rpc", ShellyRpcParser.buildWsRpcUrl(ip));
  }

  @ParameterizedTest
  @ValueSource(
      strings = {
        "",
        "   ",
        "0.0.0.0",
        "255.255.255.255",
        "10.0.0.01",
        "01.2.3.4",
        "256.1.1.1",
        "1.2.3",
        "1.2.3.4.5",
        "1.2.3.4:80",
        "http://192.168.1.1",
        "evil.com",
        "evil.com\r\nHost: x",
        "192.168.1.1\n",
        "192.168.1.1/rpc",
        "1.2.3.",
        ".1.2.3.4",
        "a.b.c.d",
        "192.168.1.٠"
      })
  void invalidIpv4Rejected(String ip) {
    assertFalse(ShellyRpcParser.isValidIpv4(ip));
    assertThrows(IllegalArgumentException.class, () -> ShellyRpcParser.buildWsRpcUrl(ip));
  }

  @Test
  void nullIpv4Rejected() {
    assertFalse(ShellyRpcParser.isValidIpv4(null));
    assertThrows(IllegalArgumentException.class, () -> ShellyRpcParser.buildWsRpcUrl(null));
  }

  @Test
  void requestBuildersValidateSwitchId() {
    assertEquals(
        "{\"id\":7,\"src\":\"bar-backend\",\"method\":\"Shelly.GetStatus\"}",
        ShellyRpcParser.buildGetStatus(7));
    assertTrue(ShellyRpcParser.buildGetComponents(8).contains("\"Shelly.GetComponents\""));
    assertTrue(ShellyRpcParser.buildSwitchSet(9, 0, true).contains("\"on\":true"));
    assertTrue(ShellyRpcParser.buildSwitchSet(10, 3, false).contains("\"on\":false"));
    assertTrue(ShellyRpcParser.buildSwitchToggle(11, 2).contains("\"Switch.Toggle\""));

    assertThrows(IllegalArgumentException.class, () -> ShellyRpcParser.buildSwitchSet(1, -1, true));
    assertThrows(IllegalArgumentException.class, () -> ShellyRpcParser.buildSwitchSet(1, 4, true));
    assertThrows(IllegalArgumentException.class, () -> ShellyRpcParser.buildSwitchToggle(1, -1));
    assertThrows(IllegalArgumentException.class, () -> ShellyRpcParser.buildSwitchToggle(1, 4));
  }

  @Test
  void emptyAndNullPayloadsRejected() {
    assertEquals(
        ParseStatus.EMPTY_BODY,
        ShellyRpcParser.parseMessage(null, BthomeSensorMap.empty()).status());
    assertEquals(
        ParseStatus.EMPTY_BODY, ShellyRpcParser.parseMessage("", BthomeSensorMap.empty()).status());
    assertEquals(
        ParseStatus.EMPTY_BODY,
        ShellyRpcParser.parseMessage("  \t\r\n ", BthomeSensorMap.empty()).status());
  }

  @Test
  void oversizedPayloadRejected() {
    String huge = "{\"pad\":\"" + "a".repeat(ShellyRpcParser.MAX_FRAME_BYTES) + "\"}";
    assertTrue(huge.getBytes(StandardCharsets.UTF_8).length > ShellyRpcParser.MAX_FRAME_BYTES);
    assertEquals(
        ParseStatus.PAYLOAD_TOO_LARGE,
        ShellyRpcParser.parseMessage(huge, BthomeSensorMap.empty()).status());
  }

  @Test
  void multibyteUtf8OversizedPayloadRejected() {
    // 5000 euro signs = 15000 bytes, 6000 euro signs = 18000 bytes (> 16384 bytes despite 6000
    // chars)
    String hugeUtf8 = "{\"p\":\"" + "€".repeat(6000) + "\"}";
    assertTrue(hugeUtf8.length() < ShellyRpcParser.MAX_FRAME_BYTES);
    assertTrue(hugeUtf8.getBytes(StandardCharsets.UTF_8).length > ShellyRpcParser.MAX_FRAME_BYTES);
    assertEquals(
        ParseStatus.PAYLOAD_TOO_LARGE,
        ShellyRpcParser.parseMessage(hugeUtf8, BthomeSensorMap.empty()).status());
  }

  @Test
  void depthExceededRejectedBeforeJsonBind() {
    StringBuilder sb = new StringBuilder();
    for (int i = 0; i < ShellyRpcParser.MAX_JSON_DEPTH + 1; i++) {
      sb.append("{\"a\":");
    }
    sb.append("1");
    for (int i = 0; i < ShellyRpcParser.MAX_JSON_DEPTH + 1; i++) {
      sb.append("}");
    }
    assertEquals(
        ParseStatus.DEPTH_EXCEEDED,
        ShellyRpcParser.parseMessage(sb.toString(), BthomeSensorMap.empty()).status());
  }

  @Test
  void bracesInsideStringsDoNotTriggerDepthError() {
    String json =
        "{\"id\":1,\"result\":{\"note\":\""
            + "{".repeat(30)
            + "\",\"switch:0\":{\"output\":true}}}";
    ParseResult result = ShellyRpcParser.parseMessage(json, BthomeSensorMap.empty());
    assertEquals(ParseStatus.OK, result.status());
    assertEquals(Boolean.TRUE, result.relayOn());
  }

  @Test
  void malformedJsonAndNonFiniteTokensRejected() {
    String[] bad = {
      "{",
      "[]",
      "\"str\"",
      "{\"id\":1,}",
      "{\"id\":1} trailing",
      "{\"id\":1,\"x\":NaN}",
      "{\"id\":1,\"x\":Infinity}",
      "{\"id\":1,\"x\":-Infinity}",
      "{\"id\":1,\"s\":\"unterminated",
      "{\"id\":1,\"s\":\"bad\u0007ctrl\"}"
    };
    for (String payload : bad) {
      assertEquals(
          ParseStatus.MALFORMED_JSON,
          ShellyRpcParser.parseMessage(payload, BthomeSensorMap.empty()).status(),
          "Expected MALFORMED_JSON for: " + payload);
    }
  }

  @Test
  void emptyObjectReturnsMissingField() {
    assertEquals(
        ParseStatus.MISSING_FIELD,
        ShellyRpcParser.parseMessage("{}", BthomeSensorMap.empty()).status());
  }

  @Test
  void deviceRpcErrorDetected() {
    String json = "{\"id\":42,\"error\":{\"code\":-104,\"message\":\"bad\"}}";
    ParseResult result = ShellyRpcParser.parseMessage(json, BthomeSensorMap.empty());
    assertEquals(ParseStatus.DEVICE_RPC_ERROR, result.status());
    assertEquals(42, result.reqId());
  }

  @Test
  void invalidFieldTypesRejected() {
    assertEquals(
        ParseStatus.INVALID_FIELD_TYPE,
        ShellyRpcParser.parseMessage("{\"id\":\"abc\",\"result\":{}}", BthomeSensorMap.empty())
            .status());
    assertEquals(
        ParseStatus.INVALID_FIELD_TYPE,
        ShellyRpcParser.parseMessage("{\"method\":123,\"params\":{}}", BthomeSensorMap.empty())
            .status());
    assertEquals(
        ParseStatus.INVALID_FIELD_TYPE,
        ShellyRpcParser.parseMessage(
                "{\"id\":1,\"result\":{\"was_on\":\"yes\"}}", BthomeSensorMap.empty())
            .status());
    assertEquals(
        ParseStatus.INVALID_FIELD_TYPE,
        ShellyRpcParser.parseMessage(
                "{\"id\":1,\"result\":{\"switch:0\":{\"output\":\"on\"}}}", BthomeSensorMap.empty())
            .status());
    BthomeSensorMap map =
        new BthomeSensorMap("bthomesensor:200", "bthomesensor:201", "bthomesensor:202");
    assertEquals(
        ParseStatus.INVALID_FIELD_TYPE,
        ShellyRpcParser.parseMessage(
                "{\"method\":\"NotifyStatus\",\"params\":{\"bthomesensor:200\":{\"value\":\"hot\"}}}",
                map)
            .status());
  }

  @Test
  void discoversBthomeComponentsAndParsesValues() {
    String componentsJson =
        """
        {
          "id": 2,
          "result": {
            "components": [
              {"key": "bthomedevice:200", "config": {"id": 200}, "status": {"battery": 88}},
              {"key": "bthomesensor:201", "config": {"obj_id": 2}, "status": {"value": 21.7}},
              {"key": "bthomesensor:202", "config": {"obj_id": 3}, "status": {"value": 54.0}},
              {"key": "bthomesensor:203", "config": {"obj_id": 1}, "status": {"value": 92.0}},
              {"key": "switch:0", "status": {"output": true}}
            ]
          }
        }
        """;
    ParseResult compResult = ShellyRpcParser.parseMessage(componentsJson, BthomeSensorMap.empty());
    assertEquals(ParseStatus.OK, compResult.status());
    assertEquals(2, compResult.reqId());
    assertEquals(Boolean.TRUE, compResult.relayOn());
    assertEquals(21.7, compResult.temperatureC(), 0.0001);
    assertEquals(54.0, compResult.humidityPct(), 0.0001);
    // Sensor obj_id=1 takes precedence over bthomedevice battery
    assertEquals(92.0, compResult.batteryPct(), 0.0001);
    assertNotNull(compResult.sensorMap());
    assertEquals("bthomesensor:201", compResult.sensorMap().temperatureKey());
    assertEquals("bthomesensor:202", compResult.sensorMap().humidityKey());
    assertEquals("bthomesensor:203", compResult.sensorMap().batteryKey());

    // Subsequent NotifyStatus uses discovered sensorMap
    String notifyJson =
        """
        {
          "method": "NotifyStatus",
          "params": {
            "switch:0": {"output": false},
            "bthomesensor:201": {"value": 19.3},
            "bthomesensor:202": {"value": 61}
          }
        }
        """;
    ParseResult notifyResult = ShellyRpcParser.parseMessage(notifyJson, compResult.sensorMap());
    assertEquals(ParseStatus.OK, notifyResult.status());
    assertEquals(Boolean.FALSE, notifyResult.relayOn());
    assertEquals(19.3, notifyResult.temperatureC(), 0.0001);
    assertEquals(61.0, notifyResult.humidityPct(), 0.0001);
    assertNull(notifyResult.batteryPct());
  }

  @Test
  void supportsAlternateBthomeObjectIdsAndDeviceBatteryFallback() {
    String componentsJson =
        """
        {
          "id": 5,
          "result": {
            "components": [
              {"key": "bthomedevice:200", "status": {"battery": 73}},
              {"key": "bthomesensor:210", "config": {"obj_id": 69}, "status": {"value": 20.5}},
              {"key": "bthomesensor:211", "config": {"obj_id": 46}, "status": {"value": 45.5}}
            ]
          }
        }
        """;
    ParseResult result = ShellyRpcParser.parseMessage(componentsJson, BthomeSensorMap.empty());
    assertEquals(ParseStatus.OK, result.status());
    assertEquals("bthomesensor:210", result.sensorMap().temperatureKey());
    assertEquals("bthomesensor:211", result.sensorMap().humidityKey());
    assertEquals(20.5, result.temperatureC(), 0.0001);
    assertEquals(45.5, result.humidityPct(), 0.0001);
    assertEquals(73.0, result.batteryPct(), 0.0001);
  }

  @Test
  void outOfRangeSensorValuesAreDroppedWithoutDroppingRelay() {
    BthomeSensorMap map =
        new BthomeSensorMap("bthomesensor:201", "bthomesensor:202", "bthomesensor:203");
    String notifyJson =
        """
        {
          "method": "NotifyStatus",
          "params": {
            "switch:0": {"output": true},
            "bthomesensor:201": {"value": 1e400},
            "bthomesensor:202": {"value": 101.0},
            "bthomesensor:203": {"value": -1.0}
          }
        }
        """;
    ParseResult result = ShellyRpcParser.parseMessage(notifyJson, map);
    assertEquals(ParseStatus.OK, result.status());
    assertEquals(Boolean.TRUE, result.relayOn());
    assertNull(result.temperatureC());
    assertNull(result.humidityPct());
    assertNull(result.batteryPct());

    String tempTooLow =
        "{\"method\":\"NotifyStatus\",\"params\":{\"bthomesensor:201\":{\"value\":-40.1}}}";
    String tempTooHigh =
        "{\"method\":\"NotifyStatus\",\"params\":{\"bthomesensor:201\":{\"value\":80.1}}}";
    assertNull(ShellyRpcParser.parseMessage(tempTooLow, map).temperatureC());
    assertNull(ShellyRpcParser.parseMessage(tempTooHigh, map).temperatureC());
  }

  @Test
  void parsesSwitchSetWasOnCorrelation() {
    String ack = "{\"id\":15,\"result\":{\"was_on\":false}}";
    ParseResult result = ShellyRpcParser.parseMessage(ack, BthomeSensorMap.empty());
    assertEquals(ParseStatus.OK, result.status());
    assertEquals(15, result.reqId());
    assertEquals(Boolean.FALSE, result.wasOn());
    assertEquals(Boolean.TRUE, result.relayOn());
  }

  @Test
  void ignoresParamsForUnknownMethods() {
    String json = "{\"method\":\"NotifyEvent\",\"params\":{\"switch:0\":{\"output\":true}}}";
    ParseResult result = ShellyRpcParser.parseMessage(json, BthomeSensorMap.empty());
    assertEquals(ParseStatus.OK, result.status());
    assertNull(result.relayOn());
  }
}
