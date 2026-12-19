package bar.app.drinks.entity;

import io.quarkus.hibernate.orm.panache.PanacheEntityBase;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "drink_category")
public class DrinkCategory extends PanacheEntityBase {

  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  public Long id;

  @Column(name = "name", nullable = false, unique = true)
  public String name;

  @Column(name = "color", nullable = false)
  public String color = "#007AFF";

  @Column(name = "sort_order", nullable = false)
  public int sortOrder;
}
