package bar.app.drinks.dto;

import java.time.Instant;

public record DrinkEntryDTO(
    Long id,
    Long targetUserId,
    String targetDisplayName,
    Long actorUserId,
    String actorDisplayName,
    Long drinkId,
    String label,
    int quantity,
    int unitPriceCents,
    int totalCents,
    String source,
    String note,
    Long invoiceId,
    Instant createdAt) {}
