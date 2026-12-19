package bar.app.billing;

import java.util.List;

public record InvoiceRunResultDTO(
    List<InvoiceSummaryDTO> invoices, int createdCount, int totalCents) {}
