package bar.app.billing;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;

public record MemberStandDTO(
    Long userId,
    String displayName,
    String avatarColor,
    int openEntriesCents,
    int openEntriesCount,
    int openInvoicesCents,
    int openInvoicesCount,
    int totalDueCents,
    List<GroupedDrink> groupedOpenDrinks,
    List<RecentOpenEntry> recentOpenEntries,
    List<OpenInvoiceSummary> openInvoices,
    List<Long> favoriteDrinkIds) {

  public record GroupedDrink(
      Long drinkId, String label, int quantity, int unitPriceCents, int totalCents) {}

  public record RecentOpenEntry(
      Long id, String label, int quantity, int totalCents, Instant createdAt, String source) {}

  public record OpenInvoiceSummary(
      Long id,
      String invoiceNumber,
      LocalDate dueDate,
      int totalCents,
      int paidCents,
      int remainingCents) {}
}
