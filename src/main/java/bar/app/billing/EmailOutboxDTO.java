package bar.app.billing;

import java.time.Instant;

public record EmailOutboxDTO(
    Long id,
    Long invoiceId,
    String recipientEmail,
    String subject,
    String htmlBody,
    String textBody,
    String status,
    String errorMessage,
    Instant createdAt,
    Instant sentAt) {

  public static EmailOutboxDTO from(EmailOutbox outbox) {
    return new EmailOutboxDTO(
        outbox.id,
        outbox.invoiceId,
        outbox.recipientEmail,
        outbox.subject,
        outbox.htmlBody,
        outbox.textBody,
        outbox.status,
        outbox.errorMessage,
        outbox.createdAt,
        outbox.sentAt);
  }
}
