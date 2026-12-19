package bar.app.smarthome.entity;

import com.fasterxml.jackson.annotation.JsonAlias;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;
import io.quarkus.hibernate.orm.panache.PanacheEntityBase;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.IdClass;
import jakarta.persistence.SequenceGenerator;
import jakarta.persistence.Table;
import jakarta.persistence.Transient;
import java.io.Serializable;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Objects;

@Entity
@IdClass(ClimateSensorState.Pk.class)
@JsonIgnoreProperties(ignoreUnknown = true)
@Table(name = "climate_sensor_state")
public class ClimateSensorState extends PanacheEntityBase {

  public static final double TREND_THRESHOLD_C_PER_HOUR = 0.3;

  @Id
  @GeneratedValue(strategy = GenerationType.SEQUENCE, generator = "climate_sensor_state_seq")
  @SequenceGenerator(
      name = "climate_sensor_state_seq",
      sequenceName = "climate_sensor_state_seq",
      allocationSize = 50)
  public Long id;

  @Id
  @Column(name = "recorded_at", nullable = false)
  public Instant recordedAt = Instant.now();

  @JsonAlias("tC")
  public Double temperature;

  @JsonAlias("rh")
  public Integer humidity;

  public Integer battery;

  public String location;

  @Transient public String trend = "stable";

  @JsonProperty("type")
  public String getType() {
    return "climate";
  }

  public void calculateAndSetTrend() {
    List<ClimateSensorState> recentStates =
        find("location = ?1 ORDER BY recordedAt DESC", location).page(0, 10).list();
    this.trend = computeTrend(recentStates);
  }

  /** Computes trend label from samples ordered newest-first using OLS slope in °C/hour. */
  public static String computeTrend(List<ClimateSensorState> recentDesc) {
    if (recentDesc == null || recentDesc.size() < 2) {
      return "stable";
    }
    List<ClimateSensorState> valid =
        recentDesc.stream()
            .filter(s -> s != null && s.recordedAt != null && s.temperature != null)
            .filter(s -> Double.isFinite(s.temperature))
            .toList();
    if (valid.size() < 2) {
      return "stable";
    }

    Instant oldest = valid.getLast().recordedAt;
    double sumX = 0.0;
    double sumY = 0.0;
    double sumXY = 0.0;
    double sumX2 = 0.0;
    int n = valid.size();

    for (ClimateSensorState sample : valid) {
      double hours = Duration.between(oldest, sample.recordedAt).toMillis() / 3_600_000.0;
      double temp = sample.temperature;
      sumX += hours;
      sumY += temp;
      sumXY += hours * temp;
      sumX2 += hours * hours;
    }

    double denom = n * sumX2 - sumX * sumX;
    if (!Double.isFinite(denom) || Math.abs(denom) < 1e-9) {
      return "stable";
    }

    double slopePerHour = (n * sumXY - sumX * sumY) / denom;
    if (!Double.isFinite(slopePerHour)) {
      return "stable";
    }
    if (slopePerHour >= TREND_THRESHOLD_C_PER_HOUR) {
      return "warmer";
    }
    if (slopePerHour <= -TREND_THRESHOLD_C_PER_HOUR) {
      return "colder";
    }
    return "stable";
  }

  public static ClimateSensorState getLatest(String location) {
    ClimateSensorState latest =
        find("location = ?1 ORDER BY recordedAt DESC", location).firstResult();
    if (latest != null) {
      latest.calculateAndSetTrend();
    }
    return latest;
  }

  public static final class Pk implements Serializable {
    public Long id;
    public Instant recordedAt;

    public Pk() {}

    public Pk(Long id, Instant recordedAt) {
      this.id = id;
      this.recordedAt = recordedAt;
    }

    @Override
    public boolean equals(Object o) {
      if (this == o) {
        return true;
      }
      if (!(o instanceof Pk pk)) {
        return false;
      }
      return Objects.equals(id, pk.id) && Objects.equals(recordedAt, pk.recordedAt);
    }

    @Override
    public int hashCode() {
      return Objects.hash(id, recordedAt);
    }
  }
}
