package bar.app.billing;

import bar.app.common.AppConfig;
import bar.app.common.AppException;
import bar.app.settings.BarSettings;
import bar.app.settings.BarSettingsService;
import bar.app.user.entity.AppUser;
import bar.app.user.entity.Role;
import io.quarkus.mailer.Mail;
import io.quarkus.mailer.Mailer;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
import jakarta.persistence.LockModeType;
import jakarta.persistence.TypedQuery;
import jakarta.transaction.Transactional;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.jboss.logging.Logger;

@ApplicationScoped
public class InvoiceService {

  private static final Logger LOG = Logger.getLogger(InvoiceService.class);
  private static final long INVOICE_RUN_LOCK_KEY = 20_260_401L;
  private static final int MAX_NOTE_LENGTH = 500;
  private static final int MAX_METHOD_LENGTH = 32;
  private static final int MAX_ERROR_LENGTH = 500;
  private static final Set<String> VALID_STATUSES =
      Set.of(Invoice.STATUS_OPEN, Invoice.STATUS_PAID, Invoice.STATUS_VOID);

  private final EntityManager em;
  private final BarSettingsService settingsService;
  private final ActivityLogWriter activityLogWriter;
  private final Mailer mailer;
  private final AppConfig appConfig;

  @Inject
  public InvoiceService(
      EntityManager em,
      BarSettingsService settingsService,
      ActivityLogWriter activityLogWriter,
      Mailer mailer,
      AppConfig appConfig) {
    this.em = em;
    this.settingsService = settingsService;
    this.activityLogWriter = activityLogWriter;
    this.mailer = mailer;
    this.appConfig = appConfig;
  }

  @Transactional
  public InvoiceRunResultDTO runInvoices(InvoiceRunRequest request, Long actorUserId) {
    String note = normalizeNote(request == null ? null : request.note());
    Set<Long> targetUserIds = normalizeUserIds(request == null ? null : request.userIds());
    if (request != null && request.userIds() != null && targetUserIds.isEmpty()) {
      return new InvoiceRunResultDTO(List.of(), 0, 0);
    }

    // Serialize concurrent invoice runs to guarantee sequential numbers and zero double-billing.
    em.createNativeQuery("SELECT pg_advisory_xact_lock(:key)")
        .setParameter("key", INVOICE_RUN_LOCK_KEY)
        .ofType(Object.class)
        .getSingleResult();

    StringBuilder sql =
        new StringBuilder(
            "SELECT id, target_user_id, total_cents FROM drink_entry "
                + "WHERE invoice_id IS NULL AND deleted_at IS NULL ");
    if (targetUserIds != null) {
      sql.append("AND target_user_id IN (:userIds) ");
    }
    sql.append("ORDER BY target_user_id, id FOR UPDATE");

    TypedQuery<Object[]> query = em.createNativeQuery(sql.toString()).ofType(Object[].class);
    if (targetUserIds != null) {
      query.setParameter("userIds", new ArrayList<>(targetUserIds));
    }

    List<Object[]> rows = query.getResultList();
    Map<Long, List<EntryRow>> byUser = new LinkedHashMap<>();
    for (Object[] row : rows) {
      long entryId = ((Number) row[0]).longValue();
      long userId = ((Number) row[1]).longValue();
      int totalCents = ((Number) row[2]).intValue();
      byUser
          .computeIfAbsent(userId, ignored -> new ArrayList<>())
          .add(new EntryRow(entryId, totalCents));
    }

    BarSettings settings = settingsService.getEntity();
    LocalDate today = LocalDate.now(ZoneOffset.UTC);
    int year = today.getYear();
    LocalDate dueDate = today.plusDays(settings.invoiceDueDays);
    long nextSeq = findMaxInvoiceSequenceForYear(year) + 1;

    List<InvoiceSummaryDTO> created = new ArrayList<>();
    int grandTotalCents = 0;

    for (Map.Entry<Long, List<EntryRow>> entry : byUser.entrySet()) {
      Long userId = entry.getKey();
      List<EntryRow> userEntries = entry.getValue();
      List<Integer> amounts = userEntries.stream().map(EntryRow::totalCents).toList();
      int userTotalCents = MoneyUtils.safeSumCents(amounts);
      if (userTotalCents <= 0) {
        continue;
      }

      String invoiceNumber = String.format(Locale.ROOT, "BAR-%04d-%04d", year, nextSeq++);
      Invoice invoice = new Invoice();
      invoice.invoiceNumber = invoiceNumber;
      invoice.userId = userId;
      invoice.status = Invoice.STATUS_OPEN;
      invoice.totalCents = userTotalCents;
      invoice.dueDate = dueDate;
      invoice.note = note;
      invoice.emailStatus = Invoice.EMAIL_NOT_SENT;
      invoice.createdBy = actorUserId;
      invoice.createdAt = Instant.now();
      em.persist(invoice);
      em.flush();

      List<Long> entryIds = userEntries.stream().map(EntryRow::id).toList();
      em.createNativeStatement(
              "UPDATE drink_entry SET invoice_id = :invoiceId WHERE id IN (:entryIds)")
          .setParameter("invoiceId", invoice.id)
          .setParameter("entryIds", entryIds)
          .execute();

      activityLogWriter.record(
          "INVOICE",
          "CREATED",
          actorUserId,
          userId,
          "Rechnung " + invoiceNumber + " erstellt (" + MoneyUtils.formatEur(userTotalCents) + ")",
          "{\"invoiceId\":" + invoice.id + ",\"entryCount\":" + entryIds.size() + "}",
          "APP");

      LOG.infof(
          "invoice_created id=%d number=%s userId=%d totalCents=%d entryCount=%d",
          invoice.id, invoiceNumber, userId, userTotalCents, entryIds.size());

      AppUser user = em.find(AppUser.class, userId);
      created.add(toSummaryDTO(invoice, user, 0));
      grandTotalCents = Math.addExact(grandTotalCents, userTotalCents);
    }

    return new InvoiceRunResultDTO(created, created.size(), grandTotalCents);
  }

  public List<InvoiceSummaryDTO> listInvoices(
      String statusFilter, Long userIdFilter, AppUser currentUser) {
    String normalizedStatus = null;
    if (statusFilter != null && !statusFilter.isBlank()) {
      normalizedStatus = statusFilter.trim().toUpperCase(Locale.ROOT);
      if (!VALID_STATUSES.contains(normalizedStatus)) {
        throw AppException.badRequest("invalid_status", "Status muss OPEN, PAID oder VOID sein");
      }
    }

    boolean privileged = isTreasurerOrAdmin(currentUser);
    Long effectiveUserId = userIdFilter;
    if (!privileged) {
      if (userIdFilter != null && !userIdFilter.equals(currentUser.id)) {
        throw AppException.forbidden(
            "forbidden", "Rechnungen anderer Benutzer können nicht angezeigt werden");
      }
      effectiveUserId = currentUser.id;
    }

    StringBuilder jpql = new StringBuilder("SELECT i FROM Invoice i WHERE 1=1");
    if (normalizedStatus != null) {
      jpql.append(" AND i.status = :status");
    }
    if (effectiveUserId != null) {
      jpql.append(" AND i.userId = :userId");
    }
    jpql.append(" ORDER BY i.createdAt DESC, i.id DESC");

    TypedQuery<Invoice> query = em.createQuery(jpql.toString(), Invoice.class);
    if (normalizedStatus != null) {
      query.setParameter("status", normalizedStatus);
    }
    if (effectiveUserId != null) {
      query.setParameter("userId", effectiveUserId);
    }

    List<Invoice> invoices = query.getResultList();
    if (invoices.isEmpty()) {
      return List.of();
    }

    List<Long> invoiceIds = invoices.stream().map(inv -> inv.id).toList();
    Map<Long, Integer> paidByInvoice = loadPaidTotals(invoiceIds);
    Map<Long, AppUser> usersById = loadUsers(invoices.stream().map(inv -> inv.userId).toList());

    List<InvoiceSummaryDTO> result = new ArrayList<>(invoices.size());
    for (Invoice inv : invoices) {
      result.add(
          toSummaryDTO(inv, usersById.get(inv.userId), paidByInvoice.getOrDefault(inv.id, 0)));
    }
    return result;
  }

  public InvoiceDetailDTO getInvoiceDetail(Long invoiceId, AppUser currentUser) {
    Invoice invoice = em.find(Invoice.class, invoiceId);
    if (invoice == null) {
      throw AppException.notFound("invoice_not_found", "Rechnung nicht gefunden");
    }
    if (!isTreasurerOrAdmin(currentUser) && !invoice.userId.equals(currentUser.id)) {
      throw AppException.forbidden(
          "forbidden", "Die Rechnung eines anderen Benutzers kann nicht angezeigt werden");
    }
    return buildDetailDTO(invoice);
  }

  @Transactional
  public InvoiceDetailDTO recordPayment(
      Long invoiceId, RecordPaymentRequest request, Long actorUserId) {
    if (request == null || request.amountCents() == null || request.amountCents() <= 0) {
      throw AppException.badRequest("invalid_amount", "Betrag muss positiv sein");
    }
    String method = normalizeMethod(request.method());
    String note = normalizeNote(request.note());

    Invoice invoice = lockInvoice(invoiceId);
    if (!Invoice.STATUS_OPEN.equals(invoice.status)) {
      throw AppException.conflict(
          "invoice_not_open", "Zahlungen können nur für offene Rechnungen erfasst werden");
    }

    int paidCents = loadPaidTotal(invoiceId);
    int remainingCents = Math.max(0, invoice.totalCents - paidCents);
    if (request.amountCents() > remainingCents) {
      throw AppException.badRequest(
          "payment_exceeds_remaining",
          "Zahlung übersteigt den offenen Betrag von " + MoneyUtils.formatEur(remainingCents));
    }

    Payment payment = new Payment();
    payment.invoiceId = invoiceId;
    payment.amountCents = request.amountCents();
    payment.method = method;
    payment.note = note;
    payment.recordedBy = actorUserId;
    payment.createdAt = Instant.now();
    em.persist(payment);
    em.flush();

    int newRemaining = remainingCents - request.amountCents();
    if (newRemaining == 0) {
      invoice.status = Invoice.STATUS_PAID;
      em.flush();
    }

    activityLogWriter.record(
        "PAYMENT",
        "RECORDED",
        actorUserId,
        invoice.userId,
        "Zahlung erfasst für "
            + invoice.invoiceNumber
            + " ("
            + MoneyUtils.formatEur(payment.amountCents)
            + ")",
        "{\"invoiceId\":"
            + invoiceId
            + ",\"paymentId\":"
            + payment.id
            + ",\"method\":\""
            + method
            + "\"}",
        "APP");

    LOG.infof(
        "payment_recorded paymentId=%d invoiceId=%d amountCents=%d method=%s invoiceStatus=%s",
        payment.id, invoiceId, payment.amountCents, method, invoice.status);

    return buildDetailDTO(invoice);
  }

  @Transactional
  public InvoiceDetailDTO deletePayment(Long invoiceId, Long paymentId, Long actorUserId) {
    Invoice invoice = lockInvoice(invoiceId);
    Payment payment =
        em.createQuery(
                "SELECT p FROM Payment p WHERE p.id = :paymentId AND p.invoiceId = :invoiceId",
                Payment.class)
            .setParameter("paymentId", paymentId)
            .setParameter("invoiceId", invoiceId)
            .getResultStream()
            .findFirst()
            .orElseThrow(
                () -> AppException.notFound("payment_not_found", "Zahlung nicht gefunden"));

    int deletedAmount = payment.amountCents;
    em.remove(payment);
    em.flush();

    if (Invoice.STATUS_PAID.equals(invoice.status)) {
      invoice.status = Invoice.STATUS_OPEN;
      em.flush();
    }

    activityLogWriter.record(
        "PAYMENT",
        "DELETED",
        actorUserId,
        invoice.userId,
        "Zahlung gelöscht bei "
            + invoice.invoiceNumber
            + " ("
            + MoneyUtils.formatEur(deletedAmount)
            + ")",
        "{\"invoiceId\":" + invoiceId + ",\"paymentId\":" + paymentId + "}",
        "APP");

    LOG.infof(
        "payment_deleted paymentId=%d invoiceId=%d invoiceStatus=%s",
        paymentId, invoiceId, invoice.status);

    return buildDetailDTO(invoice);
  }

  @Transactional
  public InvoiceDetailDTO voidInvoice(Long invoiceId, Long actorUserId) {
    Invoice invoice = lockInvoice(invoiceId);
    if (Invoice.STATUS_VOID.equals(invoice.status)) {
      throw AppException.conflict("invoice_already_void", "Rechnung wurde bereits storniert");
    }
    long paymentCount =
        em.createQuery("SELECT COUNT(p) FROM Payment p WHERE p.invoiceId = :id", Long.class)
            .setParameter("id", invoiceId)
            .getSingleResult();
    if (paymentCount > 0) {
      throw AppException.conflict(
          "invoice_has_payments",
          "Eine Rechnung mit erfassten Zahlungen kann nicht storniert werden");
    }

    invoice.status = Invoice.STATUS_VOID;
    invoice.voidedAt = Instant.now();
    invoice.voidedBy = actorUserId;

    int unlinked =
        em.createNativeStatement("UPDATE drink_entry SET invoice_id = NULL WHERE invoice_id = :id")
            .setParameter("id", invoiceId)
            .execute();
    em.flush();

    activityLogWriter.record(
        "INVOICE",
        "VOIDED",
        actorUserId,
        invoice.userId,
        "Rechnung " + invoice.invoiceNumber + " storniert",
        "{\"invoiceId\":" + invoiceId + ",\"unlinkedEntries\":" + unlinked + "}",
        "APP");

    LOG.infof(
        "invoice_voided id=%d number=%s unlinkedEntries=%d",
        invoiceId, invoice.invoiceNumber, unlinked);

    return buildDetailDTO(invoice);
  }

  @Transactional
  public EmailOutboxDTO sendInvoiceEmail(Long invoiceId, Long actorUserId) {
    Invoice invoice = lockInvoice(invoiceId);
    if (Invoice.STATUS_VOID.equals(invoice.status)) {
      throw AppException.badRequest(
          "invoice_void", "Für eine stornierte Rechnung kann keine E-Mail gesendet werden");
    }

    AppUser recipient = em.find(AppUser.class, invoice.userId);
    if (recipient == null || !MoneyUtils.isValidEmail(recipient.email)) {
      throw AppException.badRequest(
          "invalid_recipient_email", "Empfänger hat keine gültige E-Mail-Adresse");
    }

    BarSettings settings = settingsService.getEntity();
    InvoiceDetailDTO detail = buildDetailDTO(invoice);
    InvoiceEmailRenderer.RenderedEmail rendered =
        InvoiceEmailRenderer.render(detail, settings, detail.paypalUrl());

    String sanitizedRecipient = MoneyUtils.sanitizeHeader(recipient.email);
    EmailOutbox outbox = new EmailOutbox();
    outbox.invoiceId = invoice.id;
    outbox.recipientEmail = sanitizedRecipient;
    outbox.subject = rendered.subject();
    outbox.htmlBody = rendered.htmlBody();
    outbox.textBody = rendered.textBody();
    outbox.createdAt = Instant.now();

    if (appConfig.mail().smtpEnabled()) {
      try {
        Mail mail =
            Mail.withHtml(sanitizedRecipient, rendered.subject(), rendered.htmlBody())
                .setText(rendered.textBody())
                .setFrom(buildFromAddress(settings.emailFromName));
        mailer.send(mail);
        Instant now = Instant.now();
        outbox.status = EmailOutbox.STATUS_SENT;
        outbox.sentAt = now;
        invoice.emailStatus = Invoice.EMAIL_SENT;
        invoice.emailSentAt = now;

        activityLogWriter.record(
            "INVOICE",
            "EMAIL_SENT",
            actorUserId,
            invoice.userId,
            "Rechnungs-E-Mail versendet für " + invoice.invoiceNumber,
            "{\"invoiceId\":" + invoiceId + "}",
            "APP");

        LOG.infof("invoice_email_sent invoiceId=%d number=%s", invoiceId, invoice.invoiceNumber);
      } catch (RuntimeException e) {
        outbox.status = EmailOutbox.STATUS_FAILED;
        outbox.errorMessage = truncateSanitizedError(e.getMessage());
        invoice.emailStatus = Invoice.EMAIL_FAILED;
        LOG.warnf(
            "invoice_email_failed invoiceId=%d number=%s errorType=%s",
            invoiceId, invoice.invoiceNumber, e.getClass().getSimpleName());
      }
    } else {
      outbox.status = EmailOutbox.STATUS_QUEUED;
      invoice.emailStatus = Invoice.EMAIL_QUEUED;

      activityLogWriter.record(
          "INVOICE",
          "EMAIL_QUEUED",
          actorUserId,
          invoice.userId,
          "Rechnungs-E-Mail in Dev-Outbox gespeichert für " + invoice.invoiceNumber,
          "{\"invoiceId\":" + invoiceId + "}",
          "APP");

      LOG.infof("invoice_email_queued invoiceId=%d number=%s", invoiceId, invoice.invoiceNumber);
    }

    em.persist(outbox);
    em.flush();
    return EmailOutboxDTO.from(outbox);
  }

  public List<EmailOutboxDTO> listOutbox(Integer requestedLimit) {
    int limit = requestedLimit == null ? 50 : Math.clamp(requestedLimit, 1, 100);
    List<EmailOutbox> rows =
        em.createQuery(
                "SELECT o FROM EmailOutbox o ORDER BY o.createdAt DESC, o.id DESC",
                EmailOutbox.class)
            .setMaxResults(limit)
            .getResultList();
    return rows.stream().map(EmailOutboxDTO::from).toList();
  }

  private Invoice lockInvoice(Long invoiceId) {
    Invoice invoice = em.find(Invoice.class, invoiceId, LockModeType.PESSIMISTIC_WRITE);
    if (invoice == null) {
      throw AppException.notFound("invoice_not_found", "Rechnung nicht gefunden");
    }
    return invoice;
  }

  private InvoiceDetailDTO buildDetailDTO(Invoice invoice) {
    AppUser user = em.find(AppUser.class, invoice.userId);
    List<InvoiceEntryDTO> entries = loadEntriesForInvoice(invoice.id);
    List<InvoiceLineItemDTO> lineItems = groupLineItems(entries);
    List<PaymentDTO> payments =
        em
            .createQuery(
                "SELECT p FROM Payment p WHERE p.invoiceId = :invoiceId "
                    + "ORDER BY p.createdAt ASC, p.id ASC",
                Payment.class)
            .setParameter("invoiceId", invoice.id)
            .getResultList()
            .stream()
            .map(PaymentDTO::from)
            .toList();

    int paidCents =
        MoneyUtils.safeSumCents(payments.stream().map(PaymentDTO::amountCents).toList());
    int remainingCents = Math.max(0, invoice.totalCents - paidCents);

    BarSettings settings = settingsService.getEntity();
    String paypalUrl =
        Invoice.STATUS_OPEN.equals(invoice.status) && remainingCents > 0
            ? MoneyUtils.buildPaypalUrl(
                settings.paypalMeTemplate, remainingCents, invoice.invoiceNumber)
            : "";

    return new InvoiceDetailDTO(
        invoice.id,
        invoice.invoiceNumber,
        invoice.userId,
        user == null ? "" : user.displayName,
        user == null ? null : user.email,
        invoice.status,
        invoice.totalCents,
        paidCents,
        remainingCents,
        invoice.dueDate,
        invoice.note,
        invoice.emailStatus,
        invoice.emailSentAt,
        invoice.createdBy,
        invoice.createdAt,
        invoice.voidedAt,
        invoice.voidedBy,
        lineItems,
        entries,
        payments,
        paypalUrl,
        settings.iban,
        settings.accountHolder);
  }

  private List<InvoiceEntryDTO> loadEntriesForInvoice(Long invoiceId) {
    List<Object[]> rows =
        em.createNativeQuery(
                "SELECT id, label, quantity, unit_price_cents, total_cents, source, note, created_at "
                    + "FROM drink_entry "
                    + "WHERE invoice_id = :invoiceId AND deleted_at IS NULL "
                    + "ORDER BY created_at ASC, id ASC")
            .setParameter("invoiceId", invoiceId)
            .ofType(Object[].class)
            .getResultList();
    List<InvoiceEntryDTO> result = new ArrayList<>(rows.size());
    for (Object[] row : rows) {
      result.add(
          new InvoiceEntryDTO(
              ((Number) row[0]).longValue(),
              (String) row[1],
              ((Number) row[2]).intValue(),
              ((Number) row[3]).intValue(),
              ((Number) row[4]).intValue(),
              (String) row[5],
              (String) row[6],
              toInstant(row[7])));
    }
    return result;
  }

  private static List<InvoiceLineItemDTO> groupLineItems(List<InvoiceEntryDTO> entries) {
    Map<LineKey, int[]> grouped = new LinkedHashMap<>();
    for (InvoiceEntryDTO entry : entries) {
      LineKey key = new LineKey(entry.label(), entry.unitPriceCents());
      int[] acc = grouped.computeIfAbsent(key, ignored -> new int[2]);
      acc[0] = Math.addExact(acc[0], entry.quantity());
      acc[1] = Math.addExact(acc[1], entry.totalCents());
    }
    List<InvoiceLineItemDTO> items = new ArrayList<>(grouped.size());
    for (Map.Entry<LineKey, int[]> e : grouped.entrySet()) {
      int qty = e.getValue()[0];
      if (qty != 0) {
        items.add(
            new InvoiceLineItemDTO(
                e.getKey().label(), qty, e.getKey().unitPriceCents(), e.getValue()[1]));
      }
    }
    items.sort(
        Comparator.comparing(InvoiceLineItemDTO::label)
            .thenComparingInt(InvoiceLineItemDTO::unitPriceCents));
    return items;
  }

  private long findMaxInvoiceSequenceForYear(int year) {
    String pattern = String.format(Locale.ROOT, "^BAR-%04d-[0-9]+$", year);
    Object result =
        em.createNativeQuery(
                "SELECT COALESCE(MAX(CAST(SUBSTRING(invoice_number FROM 10) AS BIGINT)), 0) "
                    + "FROM invoice WHERE invoice_number ~ :pattern")
            .setParameter("pattern", pattern)
            .ofType(Long.class)
            .getSingleResult();
    return ((Number) result).longValue();
  }

  private int loadPaidTotal(Long invoiceId) {
    Object result =
        em.createQuery(
                "SELECT COALESCE(SUM(p.amountCents), 0) FROM Payment p WHERE p.invoiceId = :id")
            .setParameter("id", invoiceId)
            .ofType(Long.class)
            .getSingleResult();
    return Math.toIntExact(((Number) result).longValue());
  }

  private Map<Long, Integer> loadPaidTotals(List<Long> invoiceIds) {
    List<Object[]> rows =
        em.createQuery(
                "SELECT p.invoiceId, SUM(p.amountCents) FROM Payment p "
                    + "WHERE p.invoiceId IN :ids GROUP BY p.invoiceId")
            .setParameter("ids", invoiceIds)
            .ofType(Object[].class)
            .getResultList();
    Map<Long, Integer> map = new HashMap<>();
    for (Object[] row : rows) {
      map.put(((Number) row[0]).longValue(), Math.toIntExact(((Number) row[1]).longValue()));
    }
    return map;
  }

  private Map<Long, AppUser> loadUsers(List<Long> userIds) {
    if (userIds.isEmpty()) {
      return Map.of();
    }
    Set<Long> uniqueIds = new LinkedHashSet<>(userIds);
    List<AppUser> users =
        em.createQuery("SELECT u FROM AppUser u WHERE u.id IN :ids", AppUser.class)
            .setParameter("ids", uniqueIds)
            .getResultList();
    Map<Long, AppUser> map = new HashMap<>();
    for (AppUser user : users) {
      map.put(user.id, user);
    }
    return map;
  }

  private static InvoiceSummaryDTO toSummaryDTO(Invoice invoice, AppUser user, int paidCents) {
    int remaining = Math.max(0, invoice.totalCents - paidCents);
    return new InvoiceSummaryDTO(
        invoice.id,
        invoice.invoiceNumber,
        invoice.userId,
        user == null ? "" : user.displayName,
        user == null ? null : user.email,
        invoice.status,
        invoice.totalCents,
        paidCents,
        remaining,
        invoice.dueDate,
        invoice.note,
        invoice.emailStatus,
        invoice.emailSentAt,
        invoice.createdAt,
        invoice.voidedAt);
  }

  private String buildFromAddress(String settingsFromName) {
    String addr = MoneyUtils.sanitizeHeader(appConfig.mail().fromAddress());
    if (!MoneyUtils.isValidEmail(addr)) {
      addr = "kasse@homebar.local";
    }
    String rawName =
        settingsFromName != null && !settingsFromName.isBlank()
            ? settingsFromName
            : appConfig.mail().fromName();
    String cleanName =
        MoneyUtils.sanitizeHeader(rawName)
            .replace("\"", "")
            .replace("<", "")
            .replace(">", "")
            .trim();
    if (cleanName.isEmpty()) {
      return addr;
    }
    return cleanName + " <" + addr + ">";
  }

  private static boolean isTreasurerOrAdmin(AppUser user) {
    return user.hasRole(Role.TREASURER) || user.hasRole(Role.ADMIN);
  }

  private static String normalizeNote(String raw) {
    if (raw == null) {
      return null;
    }
    if (raw.indexOf('\0') >= 0) {
      throw AppException.badRequest("invalid_note", "Notiz enthält ungültige Zeichen");
    }
    String trimmed = raw.trim();
    if (trimmed.length() > MAX_NOTE_LENGTH) {
      throw AppException.badRequest(
          "invalid_note", "Notiz darf höchstens " + MAX_NOTE_LENGTH + " Zeichen lang sein");
    }
    return trimmed.isEmpty() ? null : trimmed;
  }

  private static String normalizeMethod(String raw) {
    if (raw == null) {
      throw AppException.badRequest("invalid_method", "Zahlungsart ist erforderlich");
    }
    String sanitized = MoneyUtils.sanitizeHeader(raw).toUpperCase(Locale.ROOT);
    if (sanitized.isEmpty() || sanitized.length() > MAX_METHOD_LENGTH) {
      throw AppException.badRequest(
          "invalid_method",
          "Zahlungsart muss zwischen 1 und " + MAX_METHOD_LENGTH + " Zeichen lang sein");
    }
    return sanitized;
  }

  private static Set<Long> normalizeUserIds(List<Long> userIds) {
    if (userIds == null) {
      return null;
    }
    Set<Long> valid = new LinkedHashSet<>();
    for (Long id : userIds) {
      if (id == null || id <= 0) {
        throw AppException.badRequest(
            "invalid_user_id", "Benutzer-IDs müssen positive Ganzzahlen sein");
      }
      valid.add(id);
    }
    return valid;
  }

  private static String truncateSanitizedError(String message) {
    String clean = MoneyUtils.sanitizeHeader(message == null ? "Mail send failed" : message);
    if (clean.isEmpty()) {
      clean = "Mail send failed";
    }
    return clean.length() <= MAX_ERROR_LENGTH ? clean : clean.substring(0, MAX_ERROR_LENGTH);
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

  private record EntryRow(long id, int totalCents) {}

  private record LineKey(String label, int unitPriceCents) {}
}
