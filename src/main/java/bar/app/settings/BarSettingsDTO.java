package bar.app.settings;

public record BarSettingsDTO(
    String barName,
    String paypalMeTemplate,
    String iban,
    String accountHolder,
    int invoiceDueDays,
    String emailFromName,
    String emailIntro,
    boolean kioskPinConfigured) {

  public static BarSettingsDTO from(BarSettings settings) {
    return new BarSettingsDTO(
        settings.barName,
        settings.paypalMeTemplate,
        settings.iban,
        settings.accountHolder,
        settings.invoiceDueDays,
        settings.emailFromName,
        settings.emailIntro,
        settings.kioskPinHash != null && !settings.kioskPinHash.isBlank());
  }
}
