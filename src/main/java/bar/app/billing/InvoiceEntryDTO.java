package bar.app.billing;

import java.time.Instant;

public record InvoiceEntryDTO(
    Long id,
    String label,
    int quantity,
    int unitPriceCents,
    int totalCents,
    String source,
    String note,
    Instant createdAt) {}
