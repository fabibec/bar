package bar.app.smarthome.entity;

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
import java.io.Serializable;
import java.time.Instant;
import java.util.Objects;

@Entity
@IdClass(SwitchState.Pk.class)
@JsonIgnoreProperties(ignoreUnknown = true)
@Table(name = "switch_state")
public class SwitchState extends PanacheEntityBase {

  @Id
  @GeneratedValue(strategy = GenerationType.SEQUENCE, generator = "switch_state_seq")
  @SequenceGenerator(
      name = "switch_state_seq",
      sequenceName = "switch_state_seq",
      allocationSize = 50)
  public Long id;

  @Id
  @Column(name = "recorded_at", nullable = false)
  public Instant recordedAt = Instant.now();

  public String location;

  @Column(name = "is_on", nullable = false)
  @JsonProperty("output")
  public boolean isOn;

  @JsonProperty("type")
  public String getType() {
    return "switch";
  }

  public static SwitchState getLatest(String location) {
    return find("location = ?1 ORDER BY recordedAt DESC", location).firstResult();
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
