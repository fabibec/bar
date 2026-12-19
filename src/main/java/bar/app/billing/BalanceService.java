package bar.app.billing;

import bar.app.common.AppException;
import bar.app.user.entity.AppUser;
import bar.app.user.entity.Role;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
import java.sql.Date;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.util.ArrayList;
import java.util.List;

@ApplicationScoped
public class BalanceService {

  private static final int RECENT_OPEN_ENTRIES_LIMIT = 15;
  private static final int FAVORITE_DRINKS_LIMIT = 8;

  private final EntityManager em;

  @Inject
  public BalanceService(EntityManager em) {
    this.em = em;
  }

  public BalanceDTO getBalanceForUser(Long userId) {
    Object[] entryAgg =
        (Object[])
            em.createNativeQuery(
                    "SELECT COALESCE(SUM(total_cents), 0), COUNT(*) "
                        + "FROM drink_entry "
                        + "WHERE target_user_id = :userId "
                        + "AND invoice_id IS NULL "
                        + "AND deleted_at IS NULL")
                .setParameter("userId", userId)
                .getSingleResult();

    Object[] invAgg =
        (Object[])
            em.createNativeQuery(
                    "SELECT COALESCE(SUM(GREATEST(i.total_cents - COALESCE(p.paid_cents, 0), 0)), 0), "
                        + "COUNT(i.id) "
                        + "FROM invoice i "
                        + "LEFT JOIN ("
                        + "  SELECT invoice_id, SUM(amount_cents) AS paid_cents "
                        + "  FROM payment GROUP BY invoice_id"
                        + ") p ON p.invoice_id = i.id "
                        + "WHERE i.user_id = :userId AND i.status = 'OPEN'")
                .setParameter("userId", userId)
                .getSingleResult();

    int openEntriesCents = Math.toIntExact(((Number) entryAgg[0]).longValue());
    long openEntriesCount = ((Number) entryAgg[1]).longValue();
    int openInvoicesCents = Math.toIntExact(((Number) invAgg[0]).longValue());
    long openInvoicesCount = ((Number) invAgg[1]).longValue();
    int totalDueCents = Math.addExact(openEntriesCents, openInvoicesCents);

    return new BalanceDTO(
        userId,
        openEntriesCents,
        openEntriesCount,
        openInvoicesCents,
        openInvoicesCount,
        totalDueCents);
  }

  public MemberStandDTO getMemberStand(Long userId) {
    if (userId == null || userId <= 0) {
      throw AppException.badRequest("invalid_user_id", "Invalid user id");
    }
    AppUser user = AppUser.findById(userId);
    if (user == null) {
      throw AppException.notFound("user_not_found", "User not found");
    }
    if (!user.active || !user.hasAnyRole(Role.DRINK_TARGET_ROLES)) {
      throw AppException.badRequest("invalid_target_user", "User is not an eligible drink target");
    }

    BalanceDTO balance = getBalanceForUser(userId);

    List<MemberStandDTO.GroupedDrink> groupedOpenDrinks = fetchGroupedOpenDrinks(userId);
    List<MemberStandDTO.RecentOpenEntry> recentOpenEntries = fetchRecentOpenEntries(userId);
    List<MemberStandDTO.OpenInvoiceSummary> openInvoices = fetchOpenInvoices(userId);
    List<Long> favoriteDrinkIds = fetchFavoriteDrinkIds(userId);

    return new MemberStandDTO(
        user.id,
        user.displayName,
        user.avatarColor,
        balance.openEntriesCents(),
        Math.toIntExact(balance.openEntriesCount()),
        balance.openInvoicesCents(),
        Math.toIntExact(balance.openInvoicesCount()),
        balance.totalDueCents(),
        groupedOpenDrinks,
        recentOpenEntries,
        openInvoices,
        favoriteDrinkIds);
  }

  private List<MemberStandDTO.GroupedDrink> fetchGroupedOpenDrinks(Long userId) {
    @SuppressWarnings("unchecked")
    List<Object[]> rows =
        em.createNativeQuery(
                "SELECT drink_id, label, unit_price_cents, SUM(quantity), SUM(total_cents) "
                    + "FROM drink_entry "
                    + "WHERE target_user_id = :userId "
                    + "AND invoice_id IS NULL "
                    + "AND deleted_at IS NULL "
                    + "GROUP BY drink_id, label, unit_price_cents "
                    + "HAVING SUM(quantity) <> 0 "
                    + "ORDER BY SUM(total_cents) DESC, label ASC")
            .setParameter("userId", userId)
            .getResultList();

    List<MemberStandDTO.GroupedDrink> result = new ArrayList<>(rows.size());
    for (Object[] row : rows) {
      Long drinkId = row[0] == null ? null : ((Number) row[0]).longValue();
      String label = (String) row[1];
      int unitPriceCents = Math.toIntExact(((Number) row[2]).longValue());
      int quantity = Math.toIntExact(((Number) row[3]).longValue());
      int totalCents = Math.toIntExact(((Number) row[4]).longValue());
      result.add(
          new MemberStandDTO.GroupedDrink(drinkId, label, quantity, unitPriceCents, totalCents));
    }
    return List.copyOf(result);
  }

  private List<Long> fetchFavoriteDrinkIds(Long userId) {
    @SuppressWarnings("unchecked")
    List<Object> rows =
        em.createNativeQuery(
                "SELECT e.drink_id "
                    + "FROM drink_entry e "
                    + "JOIN drink d ON d.id = e.drink_id "
                    + "WHERE e.target_user_id = :userId "
                    + "AND e.drink_id IS NOT NULL "
                    + "AND e.deleted_at IS NULL "
                    + "AND d.active = true "
                    + "GROUP BY e.drink_id "
                    + "HAVING SUM(e.quantity) > 0 "
                    + "ORDER BY SUM(e.quantity) DESC, MAX(e.created_at) DESC, e.drink_id ASC "
                    + "LIMIT :limit")
            .setParameter("userId", userId)
            .setParameter("limit", FAVORITE_DRINKS_LIMIT)
            .getResultList();

    if (rows.isEmpty()) {
      return List.of();
    }
    List<Long> result = new ArrayList<>(rows.size());
    for (Object row : rows) {
      result.add(((Number) row).longValue());
    }
    return List.copyOf(result);
  }

  private List<MemberStandDTO.RecentOpenEntry> fetchRecentOpenEntries(Long userId) {
    @SuppressWarnings("unchecked")
    List<Object[]> rows =
        em.createNativeQuery(
                "SELECT id, label, quantity, total_cents, created_at, source "
                    + "FROM drink_entry "
                    + "WHERE target_user_id = :userId "
                    + "AND invoice_id IS NULL "
                    + "AND deleted_at IS NULL "
                    + "ORDER BY created_at DESC, id DESC "
                    + "LIMIT :limit")
            .setParameter("userId", userId)
            .setParameter("limit", RECENT_OPEN_ENTRIES_LIMIT)
            .getResultList();

    List<MemberStandDTO.RecentOpenEntry> result = new ArrayList<>(rows.size());
    for (Object[] row : rows) {
      Long id = ((Number) row[0]).longValue();
      String label = (String) row[1];
      int quantity = Math.toIntExact(((Number) row[2]).longValue());
      int totalCents = Math.toIntExact(((Number) row[3]).longValue());
      Instant createdAt = toInstant(row[4]);
      String source = (String) row[5];
      result.add(
          new MemberStandDTO.RecentOpenEntry(id, label, quantity, totalCents, createdAt, source));
    }
    return List.copyOf(result);
  }

  private List<MemberStandDTO.OpenInvoiceSummary> fetchOpenInvoices(Long userId) {
    @SuppressWarnings("unchecked")
    List<Object[]> rows =
        em.createNativeQuery(
                "SELECT i.id, i.invoice_number, i.due_date, i.total_cents, "
                    + "COALESCE(p.paid_cents, 0) "
                    + "FROM invoice i "
                    + "LEFT JOIN ("
                    + "  SELECT invoice_id, SUM(amount_cents) AS paid_cents "
                    + "  FROM payment GROUP BY invoice_id"
                    + ") p ON p.invoice_id = i.id "
                    + "WHERE i.user_id = :userId AND i.status = 'OPEN' "
                    + "ORDER BY i.due_date ASC, i.id ASC")
            .setParameter("userId", userId)
            .getResultList();

    List<MemberStandDTO.OpenInvoiceSummary> result = new ArrayList<>(rows.size());
    for (Object[] row : rows) {
      Long id = ((Number) row[0]).longValue();
      String invoiceNumber = (String) row[1];
      LocalDate dueDate = toLocalDate(row[2]);
      int totalCents = Math.toIntExact(((Number) row[3]).longValue());
      int paidCents = Math.toIntExact(((Number) row[4]).longValue());
      int remainingCents = Math.max(Math.subtractExact(totalCents, paidCents), 0);
      result.add(
          new MemberStandDTO.OpenInvoiceSummary(
              id, invoiceNumber, dueDate, totalCents, paidCents, remainingCents));
    }
    return List.copyOf(result);
  }

  @SuppressWarnings("unchecked")
  public List<BalanceDTO> listMemberBalances() {
    List<Object[]> rows =
        em.createNativeQuery(
                "SELECT u.id, "
                    + "COALESCE(e.open_cents, 0) AS open_entries_cents, "
                    + "COALESCE(e.open_count, 0) AS open_entries_count, "
                    + "COALESCE(i.open_inv_cents, 0) AS open_invoices_cents, "
                    + "COALESCE(i.open_inv_count, 0) AS open_invoices_count "
                    + "FROM app_user u "
                    + "LEFT JOIN ("
                    + "  SELECT target_user_id, SUM(total_cents) AS open_cents, "
                    + "  COUNT(*) AS open_count "
                    + "  FROM drink_entry "
                    + "  WHERE invoice_id IS NULL AND deleted_at IS NULL "
                    + "  GROUP BY target_user_id"
                    + ") e ON e.target_user_id = u.id "
                    + "LEFT JOIN ("
                    + "  SELECT inv.user_id, "
                    + "  SUM(GREATEST(inv.total_cents - COALESCE(p.paid_cents, 0), 0)) AS open_inv_cents, "
                    + "  COUNT(inv.id) AS open_inv_count "
                    + "  FROM invoice inv "
                    + "  LEFT JOIN ("
                    + "    SELECT invoice_id, SUM(amount_cents) AS paid_cents "
                    + "    FROM payment GROUP BY invoice_id"
                    + "  ) p ON p.invoice_id = inv.id "
                    + "  WHERE inv.status = 'OPEN' "
                    + "  GROUP BY inv.user_id"
                    + ") i ON i.user_id = u.id "
                    + "WHERE COALESCE(e.open_count, 0) > 0 "
                    + "OR COALESCE(i.open_inv_count, 0) > 0 "
                    + "OR (u.active = true AND EXISTS ("
                    + "  SELECT 1 FROM app_user_role r "
                    + "  WHERE r.user_id = u.id "
                    + "  AND r.role IN ('member', 'treasurer', 'smarthome', 'admin')"
                    + ")) "
                    + "ORDER BY (COALESCE(e.open_cents, 0) + COALESCE(i.open_inv_cents, 0)) DESC, "
                    + "u.id ASC")
            .getResultList();

    List<BalanceDTO> result = new ArrayList<>(rows.size());
    for (Object[] row : rows) {
      Long userId = ((Number) row[0]).longValue();
      int openEntriesCents = Math.toIntExact(((Number) row[1]).longValue());
      long openEntriesCount = ((Number) row[2]).longValue();
      int openInvoicesCents = Math.toIntExact(((Number) row[3]).longValue());
      long openInvoicesCount = ((Number) row[4]).longValue();
      int totalDueCents = Math.addExact(openEntriesCents, openInvoicesCents);
      result.add(
          new BalanceDTO(
              userId,
              openEntriesCents,
              openEntriesCount,
              openInvoicesCents,
              openInvoicesCount,
              totalDueCents));
    }
    return result;
  }

  private static Instant toInstant(Object raw) {
    if (raw == null) {
      return null;
    }
    if (raw instanceof Instant instant) {
      return instant;
    }
    if (raw instanceof OffsetDateTime odt) {
      return odt.toInstant();
    }
    if (raw instanceof Timestamp ts) {
      return ts.toInstant();
    }
    throw new IllegalStateException("Unexpected timestamp type: " + raw.getClass().getName());
  }

  private static LocalDate toLocalDate(Object raw) {
    if (raw == null) {
      return null;
    }
    if (raw instanceof LocalDate localDate) {
      return localDate;
    }
    if (raw instanceof Date sqlDate) {
      return sqlDate.toLocalDate();
    }
    throw new IllegalStateException("Unexpected date type: " + raw.getClass().getName());
  }
}
