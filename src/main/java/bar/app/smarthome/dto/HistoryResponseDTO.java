package bar.app.smarthome.dto;

import java.time.Instant;
import java.util.List;

public record HistoryResponseDTO(
    int hours, List<ClimatePoint> climate, List<SwitchPoint> switches, boolean truncated) {

  public record ClimatePoint(
      Instant recordedAt, Double temperature, Integer humidity, Integer battery) {}

  public record SwitchPoint(Instant recordedAt, boolean isOn) {}
}
