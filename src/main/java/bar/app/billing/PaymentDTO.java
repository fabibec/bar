package bar.app.billing;

import java.time.Instant;

public record PaymentDTO(
    Long id,
    Long invoiceId,
    int amountCents,
    String method,
    String note,
    Long recordedBy,
    Instant createdAt) {

  public static PaymentDTO from(Payment payment) {
    return new PaymentDTO(
        payment.id,
        payment.invoiceId,
        payment.amountCents,
        payment.method,
        payment.note,
        payment.recordedBy,
        payment.createdAt);
  }
}
