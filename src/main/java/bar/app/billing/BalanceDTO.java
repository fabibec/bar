package bar.app.billing;

public record BalanceDTO(
    Long userId,
    int openEntriesCents,
    long openEntriesCount,
    int openInvoicesCents,
    long openInvoicesCount,
    int totalDueCents) {}
