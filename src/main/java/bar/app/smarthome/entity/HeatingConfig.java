package bar.app.smarthome.entity;

import io.quarkus.hibernate.orm.panache.PanacheEntityBase;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;

@Entity
@Table(name = "heating_config")
public class HeatingConfig extends PanacheEntityBase {

  public static final long SINGLETON_ID = 1L;
  public static final String DEFAULT_SHUTDOWN_TIME = "03:00";

  @Id public Long id = SINGLETON_ID;

  @Column(name = "auto_enabled", nullable = false)
  public boolean autoEnabled;

  @Column(name = "target_temperature", nullable = false)
  public double targetTemperature = 21.0;

  @Column(name = "hysteresis_c", nullable = false)
  public double hysteresisC = 0.5;

  @Column(name = "timer_ends_at")
  public Instant timerEndsAt;

  @Column(name = "shutdown_time", nullable = false, length = 5)
  public String shutdownTime = DEFAULT_SHUTDOWN_TIME;

  @Column(name = "updated_at", nullable = false)
  public Instant updatedAt = Instant.now();

  public static HeatingConfig getSingleton() {
    return findById(SINGLETON_ID);
  }
}
