package bar.app.smarthome.shelly;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import bar.app.smarthome.shelly.ShellyRpcParser.ParseResult;
import bar.app.smarthome.shelly.ShellyRpcParser.ParseStatus;
import net.jqwik.api.ForAll;
import net.jqwik.api.Property;
import net.jqwik.api.constraints.DoubleRange;
import net.jqwik.api.constraints.IntRange;

class ShellyRpcParserPropertyTest {

  @Property(tries = 500)
  void parseMessageNeverThrowsOnArbitraryInput(@ForAll String raw) {
    ParseResult res = ShellyRpcParser.parseMessage(raw, BthomeSensorMap.empty());
    assertNotNull(res);
    assertNotNull(res.status());
    assertNotNull(res.sensorMap());
  }

  @Property(tries = 300)
  void validIpv4RoundTripsCorrectly(
      @ForAll @IntRange(min = 0, max = 255) int a,
      @ForAll @IntRange(min = 0, max = 255) int b,
      @ForAll @IntRange(min = 0, max = 255) int c,
      @ForAll @IntRange(min = 0, max = 255) int d) {
    String ip = a + "." + b + "." + c + "." + d;
    if ((a == 0 && b == 0 && c == 0 && d == 0) || (a == 255 && b == 255 && c == 255 && d == 255)) {
      assertFalse(ShellyRpcParser.isValidIpv4(ip));
    } else {
      assertTrue(ShellyRpcParser.isValidIpv4(ip));
      assertEquals("ws://" + ip + "/rpc", ShellyRpcParser.buildWsRpcUrl(ip));
    }
  }

  @Property(tries = 300)
  void numericBoundsAlwaysEnforcedOnNotifyStatus(
      @ForAll @DoubleRange(min = -200.0, max = 200.0) double temp,
      @ForAll @DoubleRange(min = -50.0, max = 150.0) double hum,
      @ForAll @DoubleRange(min = -50.0, max = 150.0) double bat) {
    BthomeSensorMap map =
        new BthomeSensorMap("bthomesensor:201", "bthomesensor:202", "bthomesensor:203");
    String json =
        "{\"method\":\"NotifyStatus\",\"params\":{"
            + "\"bthomesensor:201\":{\"value\":"
            + temp
            + "},"
            + "\"bthomesensor:202\":{\"value\":"
            + hum
            + "},"
            + "\"bthomesensor:203\":{\"value\":"
            + bat
            + "}}}";
    ParseResult res = ShellyRpcParser.parseMessage(json, map);
    assertEquals(ParseStatus.OK, res.status());
    if (temp >= ShellyRpcParser.MIN_TEMP_C && temp <= ShellyRpcParser.MAX_TEMP_C) {
      assertNotNull(res.temperatureC());
      assertTrue(
          res.temperatureC() >= ShellyRpcParser.MIN_TEMP_C
              && res.temperatureC() <= ShellyRpcParser.MAX_TEMP_C);
    } else {
      assertEquals(null, res.temperatureC());
    }
    if (hum >= 0.0 && hum <= 100.0) {
      assertNotNull(res.humidityPct());
    } else {
      assertEquals(null, res.humidityPct());
    }
    if (bat >= 0.0 && bat <= 100.0) {
      assertNotNull(res.batteryPct());
    } else {
      assertEquals(null, res.batteryPct());
    }
  }
}
