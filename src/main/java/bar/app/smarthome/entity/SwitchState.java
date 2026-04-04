package bar.app.smarthome.entity;

import java.time.Instant;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.fasterxml.jackson.annotation.JsonProperty;

import io.quarkus.hibernate.orm.panache.PanacheEntity;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Table;

@Entity
@JsonIgnoreProperties(ignoreUnknown = true)
@Table(name = "switch_state")
public class SwitchState extends PanacheEntity {

    @Column(name = "recorded_at", nullable = false)
    public Instant recordedAt = Instant.now();

    public String location;

    @Column(name = "is_on")
    @JsonProperty("output")
    public boolean isOn;

    @JsonProperty("type")
    public String getType() {
        return "switch";
    }

    public static SwitchState getLatest(String location) {
        return find("location = ?1 ORDER BY recordedAt DESC", location).firstResult();
    }


}
