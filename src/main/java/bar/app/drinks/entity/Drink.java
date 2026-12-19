package bar.app.drinks.entity;

import io.quarkus.hibernate.orm.panache.PanacheEntityBase;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "drink")
public class Drink extends PanacheEntityBase {

  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  public Long id;

  @Column(name = "category_id")
  public Long categoryId;

  @Column(name = "name", nullable = false)
  public String name;

  @Column(name = "price_cents", nullable = false)
  public int priceCents;

  @Column(name = "icon")
  public String icon;

  @Column(name = "active", nullable = false)
  public boolean active = true;

  @Column(name = "sort_order", nullable = false)
  public int sortOrder;
}
