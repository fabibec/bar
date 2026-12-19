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
@Table(name = "payment")
public class Payment extends PanacheEntityBase {

  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  public Long id;

  @Column(name = "invoice_id", nullable = false)
  public Long invoiceId;

  @Column(name = "amount_cents", nullable = false)
  public int amountCents;

  @Column(name = "method", nullable = false)
  public String method = "PAYPAL";

  @Column(name = "note")
  public String note;

  @Column(name = "recorded_by")
  public Long recordedBy;

  @Column(name = "created_at", nullable = false)
  public Instant createdAt = Instant.now();
}
