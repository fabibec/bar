package bar.app.billing;

import java.time.Instant;
import java.time.LocalDate;

public record InvoiceSummaryDTO(
    Long id,
    String invoiceNumber,
    Long userId,
    String userDisplayName,
    String userEmail,
    String status,
    int totalCents,
    int paidCents,
    int remainingCents,
    LocalDate dueDate,
    String note,
    String emailStatus,
    Instant emailSentAt,
    Instant createdAt,
    Instant voidedAt) {}
