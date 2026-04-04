package bar.app.smarthome.entity;

import java.time.Instant;
import java.util.List;

import com.fasterxml.jackson.annotation.JsonAlias;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;

import io.quarkus.hibernate.orm.panache.PanacheEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Table;
import jakarta.persistence.Transient;

@Entity
@JsonIgnoreProperties(ignoreUnknown = true)
@Table(name = "climate_sensor_state")
public class ClimateSensorState extends PanacheEntity {

    @Column(name = "recorded_at", nullable = false)
    public Instant recordedAt = Instant.now();

    @JsonAlias("tC")
    public double temperature;

    @JsonAlias("rh")
    public int humidity;

    public int battery;

    public String location;

    @Transient
    public String trend = "stable";

    @JsonProperty("type")
    public String getType() {
        return "climate";
    }

    public void calculateAndSetTrend() {
        List<ClimateSensorState> recentStates = find("location = ?1 ORDER BY recordedAt DESC", location)
                .page(0, 10)
                .list();
        
        if (recentStates.size() < 2) {
            this.trend = "stable";
            return;
        }

        double sumX = 0, sumY = 0, sumXY = 0, sumX2 = 0;
        int n = recentStates.size();
        for (int i = 0; i < n; i++) {
            double x = n - 1 - i; // Chronological order
            double y = recentStates.get(i).temperature;
            sumX += x;
            sumY += y;
            sumXY += x * y;
            sumX2 += x * x;
        }
        
        double slope = (n * sumXY - sumX * sumY) / (n * sumX2 - sumX * sumX);
        
        if (slope > 0.05) this.trend = "warmer";
        else if (slope < -0.05) this.trend = "colder";
        else this.trend = "stable";
    }

    // Static helper for your Dashboard refresh
    public static ClimateSensorState getLatest(String location) {
        ClimateSensorState latest = find("location = ?1 ORDER BY recordedAt DESC", location).firstResult();
        if (latest != null) {
            latest.calculateAndSetTrend();
        }
        return latest;
    }
}
