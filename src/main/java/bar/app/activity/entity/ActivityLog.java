package bar.app.activity.entity;

import io.quarkus.hibernate.orm.panache.PanacheEntityBase;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;

@Entity
@Table(name = "activity_log")
public class ActivityLog extends PanacheEntityBase {

  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  public Long id;

  @Column(name = "category", nullable = false)
  public String category;

  @Column(name = "action", nullable = false)
  public String action;

  @Column(name = "actor_user_id")
  public Long actorUserId;

  @Column(name = "target_user_id")
  public Long targetUserId;

  @Column(name = "summary", nullable = false)
  public String summary;

  @Column(name = "metadata_json")
  public String metadataJson;

  @Column(name = "source", nullable = false)
  public String source = ActivitySource.APP.name();

  @Column(name = "created_at", nullable = false)
  public Instant createdAt = Instant.now();
}
