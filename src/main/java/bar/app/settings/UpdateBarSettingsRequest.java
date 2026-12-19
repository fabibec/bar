package bar.app.settings;

public record UpdateBarSettingsRequest(
    String barName,
    String paypalMeTemplate,
    String iban,
    String accountHolder,
    Integer invoiceDueDays,
    String emailFromName,
    String emailIntro,
    String newKioskPin,
    Boolean clearKioskPin) {}
