package bar.app.billing;

import io.quarkus.hibernate.orm.panache.PanacheEntityBase;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;

@Entity
@Table(name = "email_outbox")
public class EmailOutbox extends PanacheEntityBase {

  public static final String STATUS_QUEUED = "QUEUED";
  public static final String STATUS_SENT = "SENT";
  public static final String STATUS_FAILED = "FAILED";

  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  public Long id;

  @Column(name = "invoice_id")
  public Long invoiceId;

  @Column(name = "recipient_email", nullable = false)
  public String recipientEmail;

  @Column(name = "subject", nullable = false)
  public String subject;

  @Column(name = "html_body", nullable = false)
  public String htmlBody;

  @Column(name = "text_body", nullable = false)
  public String textBody;

  @Column(name = "status", nullable = false)
  public String status = STATUS_QUEUED;

  @Column(name = "error_message")
  public String errorMessage;

  @Column(name = "created_at", nullable = false)
  public Instant createdAt = Instant.now();

  @Column(name = "sent_at")
  public Instant sentAt;
}
