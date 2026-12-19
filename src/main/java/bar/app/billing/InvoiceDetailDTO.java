package bar.app.billing;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

public record InvoiceDetailDTO(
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
    Long createdBy,
    Instant createdAt,
    Instant voidedAt,
    Long voidedBy,
    List<InvoiceLineItemDTO> lineItems,
    List<InvoiceEntryDTO> entries,
    List<PaymentDTO> payments,
    String paypalUrl,
    String iban,
    String accountHolder) {}
