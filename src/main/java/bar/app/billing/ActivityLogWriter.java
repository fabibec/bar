package bar.app.billing;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
import java.time.Instant;

/** Writes activity_log rows via native SQL to avoid owning a duplicate JPA entity. */
@ApplicationScoped
public class ActivityLogWriter {

  private final EntityManager em;

  @Inject
  public ActivityLogWriter(EntityManager em) {
    this.em = em;
  }

  public void record(
      String category,
      String action,
      Long actorUserId,
      Long targetUserId,
      String summary,
      String metadataJson,
      String source) {
    em.createNativeQuery(
            "INSERT INTO activity_log "
                + "(category, action, actor_user_id, target_user_id, summary, metadata_json, "
                + "source, created_at) "
                + "VALUES (:category, :action, :actorUserId, :targetUserId, :summary, "
                + ":metadataJson, :source, :createdAt)")
        .setParameter("category", category)
        .setParameter("action", action)
        .setParameter("actorUserId", actorUserId)
        .setParameter("targetUserId", targetUserId)
        .setParameter("summary", summary)
        .setParameter("metadataJson", metadataJson)
        .setParameter("source", source == null ? "APP" : source)
        .setParameter("createdAt", Instant.now())
        .executeUpdate();
  }
}
