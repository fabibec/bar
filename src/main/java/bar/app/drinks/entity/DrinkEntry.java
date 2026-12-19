package bar.app.drinks.entity;

import io.quarkus.hibernate.orm.panache.PanacheEntityBase;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;

@Entity
@Table(name = "drink_entry")
public class DrinkEntry extends PanacheEntityBase {

  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  public Long id;

  @Column(name = "target_user_id", nullable = false)
  public Long targetUserId;

  @Column(name = "actor_user_id", nullable = false)
  public Long actorUserId;

  @Column(name = "drink_id")
  public Long drinkId;

  @Column(name = "label", nullable = false)
  public String label;

  @Column(name = "quantity", nullable = false)
  public int quantity;

  @Column(name = "unit_price_cents", nullable = false)
  public int unitPriceCents;

  @Column(name = "total_cents", nullable = false)
  public int totalCents;

  @Column(name = "source", nullable = false)
  public String source = "APP";

  @Column(name = "note")
  public String note;

  @Column(name = "invoice_id")
  public Long invoiceId;

  @Column(name = "created_at", nullable = false)
  public Instant createdAt = Instant.now();

  @Column(name = "deleted_at")
  public Instant deletedAt;

  @Column(name = "deleted_by")
  public Long deletedBy;
}
