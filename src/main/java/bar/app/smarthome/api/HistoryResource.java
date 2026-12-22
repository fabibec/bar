package bar.app.smarthome.api;

import bar.app.common.AppConfig;
import bar.app.common.AppException;
import bar.app.smarthome.dto.HistoryResponseDTO;
import bar.app.smarthome.dto.HistoryResponseDTO.ClimatePoint;
import bar.app.smarthome.dto.HistoryResponseDTO.SwitchPoint;
import bar.app.smarthome.entity.ClimateSensorState;
import bar.app.smarthome.entity.SwitchState;
import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.ws.rs.DefaultValue;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.ArrayList;
import java.util.List;

@Path("/api/history")
@Produces(MediaType.APPLICATION_JSON)
public class HistoryResource {

  public static final int MIN_HOURS = 1;
  public static final int MAX_HOURS = 336;
  public static final int MAX_CLIMATE_POINTS = 400;

  private final AppConfig appConfig;

  @Inject
  public HistoryResource(AppConfig appConfig) {
    this.appConfig = appConfig;
  }

  @GET
  @RolesAllowed({"smarthome", "admin"})
  public HistoryResponseDTO getHistory(@QueryParam("hours") @DefaultValue("24") int hours) {
    int validHours = validateHours(hours);
    Instant since = Instant.now().minus(validHours, ChronoUnit.HOURS);
    String location = appConfig.shelly().location();

    List<ClimateSensorState> rawClimate =
        ClimateSensorState.find(
                "location = ?1 AND recordedAt >= ?2 ORDER BY recordedAt ASC", location, since)
            .list();
    boolean truncated = rawClimate.size() > MAX_CLIMATE_POINTS;
    List<ClimateSensorState> sampledClimate = downsample(rawClimate, MAX_CLIMATE_POINTS);

    List<SwitchState> rawSwitches =
        SwitchState.find(
                "location = ?1 AND recordedAt >= ?2 ORDER BY recordedAt ASC", location, since)
            .list();

    List<ClimatePoint> climatePoints =
        sampledClimate.stream()
            .map(s -> new ClimatePoint(s.recordedAt, s.temperature, s.humidity, s.battery))
            .toList();
    List<SwitchPoint> switchPoints =
        rawSwitches.stream().map(s -> new SwitchPoint(s.recordedAt, s.isOn)).toList();

    return new HistoryResponseDTO(validHours, climatePoints, switchPoints, truncated);
  }

  public static int validateHours(int hours) {
    if (hours < MIN_HOURS || hours > MAX_HOURS) {
      throw AppException.badRequest(
          "invalid_hours",
          "Zeitraum (Stunden) muss zwischen " + MIN_HOURS + " und " + MAX_HOURS + " liegen");
    }
    return hours;
  }

  /** Evenly downsamples an ordered list while always retaining the first and last element. */
  public static <T> List<T> downsample(List<T> items, int maxPoints) {
    if (items == null || items.size() <= maxPoints || maxPoints < 2) {
      return items == null ? List.of() : items;
    }
    List<T> result = new ArrayList<>(maxPoints);
    int lastIndex = items.size() - 1;
    double step = (double) lastIndex / (maxPoints - 1);
    int prevIdx = -1;
    for (int i = 0; i < maxPoints; i++) {
      int idx = (i == maxPoints - 1) ? lastIndex : (int) Math.round(i * step);
      if (idx != prevIdx && idx <= lastIndex) {
        result.add(items.get(idx));
        prevIdx = idx;
      }
    }
    return result;
  }
}
