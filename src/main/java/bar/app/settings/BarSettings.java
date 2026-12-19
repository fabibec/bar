package bar.app.settings;

import io.quarkus.hibernate.orm.panache.PanacheEntityBase;
import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "bar_settings")
public class BarSettings extends PanacheEntityBase {

  public static final int SINGLETON_ID = 1;

  @Id
  @Column(name = "id", nullable = false)
  public Integer id = SINGLETON_ID;

  @Column(name = "bar_name", nullable = false)
  public String barName = "Die Bar";

  @Column(name = "paypal_me_template", nullable = false)
  public String paypalMeTemplate = "";

  @Column(name = "iban", nullable = false)
  public String iban = "";

  @Column(name = "account_holder", nullable = false)
  public String accountHolder = "";

  @Column(name = "invoice_due_days", nullable = false)
  public int invoiceDueDays = 14;

  @Column(name = "email_from_name", nullable = false)
  public String emailFromName = "Die Bar Kasse";

  @Column(name = "email_intro", nullable = false)
  public String emailIntro = "Hier ist deine aktuelle Getränkeabrechnung.";

  @Column(name = "kiosk_pin_hash")
  public String kioskPinHash;
}
