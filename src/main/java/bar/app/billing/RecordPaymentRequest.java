package bar.app.billing;

public record RecordPaymentRequest(Integer amountCents, String method, String note) {}
