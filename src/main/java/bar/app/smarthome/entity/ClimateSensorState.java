package bar.app.smarthome.entity;

import java.time.Instant;

import com.fasterxml.jackson.annotation.JsonAlias;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;

import io.quarkus.hibernate.orm.panache.PanacheEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;

@Entity
@JsonIgnoreProperties(ignoreUnknown = true)
public class ClimateSensorState extends PanacheEntity {

    @Column(name = "recorded_at", nullable = false)
    public Instant recordedAt = Instant.now();

    @JsonAlias("tC")
    public double temperature;

    @JsonAlias("rh")
    public int humidity;

    public int battery;

    public String location;

    @JsonProperty("type")
    public String getType() {
        return "climate";
    }

    // Static helper for your Dashboard refresh
    public static ClimateSensorState getLatest(String location) {
        return find("location = ?1 ORDER BY recordedAt DESC", location).firstResult();
    }
}
