package bar.app.billing;

import io.quarkus.hibernate.orm.panache.PanacheEntityBase;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.time.LocalDate;

@Entity
@Table(name = "invoice")
public class Invoice extends PanacheEntityBase {

  public static final String STATUS_OPEN = "OPEN";
  public static final String STATUS_PAID = "PAID";
  public static final String STATUS_VOID = "VOID";

  public static final String EMAIL_NOT_SENT = "NOT_SENT";
  public static final String EMAIL_QUEUED = "QUEUED";
  public static final String EMAIL_SENT = "SENT";
  public static final String EMAIL_FAILED = "FAILED";

  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  public Long id;

  @Column(name = "invoice_number", nullable = false, unique = true)
  public String invoiceNumber;

  @Column(name = "user_id", nullable = false)
  public Long userId;

  @Column(name = "status", nullable = false)
  public String status = STATUS_OPEN;

  @Column(name = "total_cents", nullable = false)
  public int totalCents;

  @Column(name = "due_date", nullable = false)
  public LocalDate dueDate;

  @Column(name = "note")
  public String note;

  @Column(name = "email_status", nullable = false)
  public String emailStatus = EMAIL_NOT_SENT;

  @Column(name = "email_sent_at")
  public Instant emailSentAt;

  @Column(name = "created_by")
  public Long createdBy;

  @Column(name = "created_at", nullable = false)
  public Instant createdAt = Instant.now();

  @Column(name = "voided_at")
  public Instant voidedAt;

  @Column(name = "voided_by")
  public Long voidedBy;
}
