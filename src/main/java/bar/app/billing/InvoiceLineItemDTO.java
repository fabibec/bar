package bar.app.billing;

public record InvoiceLineItemDTO(String label, int quantity, int unitPriceCents, int totalCents) {}
