package bar.app.smarthome.api;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import bar.app.common.AppException;
import bar.app.smarthome.dto.HeatingRequests;
import bar.app.smarthome.dto.HeatingRequests.UpdateConfigRequest;
import bar.app.smarthome.dto.WsCommand;
import bar.app.smarthome.entity.ClimateSensorState;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

class HistoryAndHeatingResourceTest {

  @Test
  void validatesHoursWindow() {
    assertEquals(1, HistoryResource.validateHours(1));
    assertEquals(24, HistoryResource.validateHours(24));
    assertEquals(336, HistoryResource.validateHours(336));

    assertThrows(AppException.class, () -> HistoryResource.validateHours(0));
    assertThrows(AppException.class, () -> HistoryResource.validateHours(-5));
    assertThrows(AppException.class, () -> HistoryResource.validateHours(337));
  }

  @Test
  void downsamplesLargeClimateSeriesKeepingEndpoints() {
    List<ClimateSensorState> points = new ArrayList<>();
    Instant base = Instant.parse("2026-01-01T00:00:00Z");
    for (int i = 0; i < 1000; i++) {
      ClimateSensorState s = new ClimateSensorState();
      s.recordedAt = base.plusSeconds(i * 60L);
      s.temperature = 20.0 + (i % 5);
      points.add(s);
    }
    List<ClimateSensorState> out = HistoryResource.downsample(points, 400);
    assertTrue(out.size() <= 400);
    assertEquals(points.getFirst().recordedAt, out.getFirst().recordedAt);
    assertEquals(points.getLast().recordedAt, out.getLast().recordedAt);
  }

  @Test
  void trendSlopeComputesCelsiusPerHour() {
    Instant base = Instant.parse("2026-01-01T00:00:00Z");
    ClimateSensorState older = new ClimateSensorState();
    older.recordedAt = base;
    older.temperature = 20.0;

    ClimateSensorState newer = new ClimateSensorState();
    newer.recordedAt = base.plusSeconds(3600);
    newer.temperature = 20.4;

    assertEquals("warmer", ClimateSensorState.computeTrend(List.of(newer, older)));

    newer.temperature = 19.6;
    assertEquals("colder", ClimateSensorState.computeTrend(List.of(newer, older)));

    newer.temperature = 20.1;
    assertEquals("stable", ClimateSensorState.computeTrend(List.of(newer, older)));

    assertEquals("stable", ClimateSensorState.computeTrend(List.of(newer)));
  }

  @ParameterizedTest
  @ValueSource(strings = {"00:00", "04:30", "23:59", "12:05"})
  void validShutdownTimeAccepted(String time) {
    assertTrue(HeatingRequests.isValidShutdownTime(time));
    HeatingRequests.validateConfigUpdate(new UpdateConfigRequest(21.0, 0.5, time));
  }

  @ParameterizedTest
  @ValueSource(strings = {"", "24:00", "4:30", "12:60", "ab:cd", "12:00\n", " 04:00"})
  void invalidShutdownTimeRejected(String time) {
    assertFalse(HeatingRequests.isValidShutdownTime(time));
    assertThrows(
        AppException.class,
        () -> HeatingRequests.validateConfigUpdate(new UpdateConfigRequest(21.0, 0.5, time)));
  }

  @Test
  void configBoundsValidatedStrictly() {
    assertThrows(
        AppException.class,
        () -> HeatingRequests.validateConfigUpdate(new UpdateConfigRequest(9.9, 0.5, "04:00")));
    assertThrows(
        AppException.class,
        () -> HeatingRequests.validateConfigUpdate(new UpdateConfigRequest(30.1, 0.5, "04:00")));
    assertThrows(
        AppException.class,
        () ->
            HeatingRequests.validateConfigUpdate(
                new UpdateConfigRequest(Double.NaN, 0.5, "04:00")));
    assertThrows(
        AppException.class,
        () -> HeatingRequests.validateConfigUpdate(new UpdateConfigRequest(21.0, 0.05, "04:00")));
    assertThrows(
        AppException.class,
        () -> HeatingRequests.validateConfigUpdate(new UpdateConfigRequest(21.0, 3.1, "04:00")));
  }

  @Test
  void wsCommandParsesAndRejectsMalformedPayloads() {
    WsCommand cmd = WsCommand.parse("{\"type\":\"ADJUST_TARGET\",\"delta\":0.5}");
    assertEquals(WsCommand.CommandType.ADJUST_TARGET, cmd.type());
    assertEquals(0.5, cmd.delta());

    assertEquals(WsCommand.CommandType.TOGGLE, WsCommand.parse("{\"type\":\"TOGGLE\"}").type());
    assertEquals(
        WsCommand.CommandType.SET_AUTO,
        WsCommand.parse("{\"type\":\"SET_AUTO\",\"enabled\":true}").type());

    assertThrows(AppException.class, () -> WsCommand.parse(""));
    assertThrows(AppException.class, () -> WsCommand.parse("not-json"));
    assertThrows(AppException.class, () -> WsCommand.parse("{\"type\":\"DROP_TABLE\"}"));
    assertThrows(
        AppException.class, () -> WsCommand.parse("{\"type\":\"ADJUST_TIMER\",\"deltaHours\":99}"));
  }
}
