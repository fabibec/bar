package bar.app.activity.dto;

import java.time.Instant;

public record ActivityLogDTO(
    Long id,
    String category,
    String action,
    Long actorUserId,
    String actorDisplayName,
    Long targetUserId,
    String targetDisplayName,
    String summary,
    String metadataJson,
    String source,
    Instant createdAt) {}
