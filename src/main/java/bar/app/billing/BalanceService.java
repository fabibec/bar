package bar.app.billing;

import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
import java.util.ArrayList;
import java.util.List;

@ApplicationScoped
public class BalanceService {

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
}
