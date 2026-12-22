package bar.app.settings;

import bar.app.billing.ActivityLogWriter;
import bar.app.billing.MoneyUtils;
import bar.app.common.AppException;
import bar.app.common.KioskPinHasher;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
import jakarta.transaction.Transactional;
import org.jboss.logging.Logger;

@ApplicationScoped
public class BarSettingsService {

  private static final Logger LOG = Logger.getLogger(BarSettingsService.class);
  private static final int MAX_BAR_NAME_LENGTH = 60;
  private static final int MAX_PAYPAL_LENGTH = 200;
  private static final int MAX_IBAN_LENGTH = 64;
  private static final int MAX_ACCOUNT_HOLDER_LENGTH = 120;
  private static final int MAX_EMAIL_FROM_NAME_LENGTH = 80;
  private static final int MAX_EMAIL_INTRO_LENGTH = 1000;
  private static final int MIN_DUE_DAYS = 1;
  private static final int MAX_DUE_DAYS = 90;

  private final EntityManager em;
  private final ActivityLogWriter activityLogWriter;

  @Inject
  public BarSettingsService(EntityManager em, ActivityLogWriter activityLogWriter) {
    this.em = em;
    this.activityLogWriter = activityLogWriter;
  }

  public BarSettings getEntity() {
    BarSettings settings = em.find(BarSettings.class, BarSettings.SINGLETON_ID);
    if (settings != null) {
      return settings;
    }
    return new BarSettings();
  }

  public BarSettingsDTO getSettings() {
    return BarSettingsDTO.from(getEntity());
  }

  @Transactional
  public BarSettingsDTO updateSettings(UpdateBarSettingsRequest request, Long actorUserId) {
    if (request == null) {
      throw AppException.badRequest("invalid_request", "Anfragedaten sind erforderlich");
    }

    String barName = requireTrimmedLength(request.barName(), "barName", 1, MAX_BAR_NAME_LENGTH);
    if (request.invoiceDueDays() == null
        || request.invoiceDueDays() < MIN_DUE_DAYS
        || request.invoiceDueDays() > MAX_DUE_DAYS) {
      throw AppException.badRequest(
          "invalid_due_days",
          "Zahlungsziel (Tage) muss zwischen " + MIN_DUE_DAYS + " und " + MAX_DUE_DAYS + " liegen");
    }

    String paypalMeTemplate =
        normalizeOptional(request.paypalMeTemplate(), "paypalMeTemplate", MAX_PAYPAL_LENGTH);
    if (!paypalMeTemplate.isEmpty() && !MoneyUtils.isValidPaypalTemplate(paypalMeTemplate)) {
      throw AppException.badRequest(
          "invalid_paypal_template",
          "PayPal-Link muss mit https://paypal.me/ oder https://www.paypal.me/ beginnen");
    }

    String iban = normalizeOptional(request.iban(), "iban", MAX_IBAN_LENGTH);
    String accountHolder =
        normalizeOptional(request.accountHolder(), "accountHolder", MAX_ACCOUNT_HOLDER_LENGTH);

    boolean clearPin = Boolean.TRUE.equals(request.clearKioskPin());
    boolean setPin = request.newKioskPin() != null && !request.newKioskPin().isEmpty();
    if (clearPin && setPin) {
      throw AppException.badRequest(
          "conflicting_pin_action",
          "Kiosk-PIN kann nicht gleichzeitig gesetzt und entfernt werden");
    }

    BarSettings settings = em.find(BarSettings.class, BarSettings.SINGLETON_ID);
    if (settings == null) {
      settings = new BarSettings();
      settings.id = BarSettings.SINGLETON_ID;
      em.persist(settings);
    }

    settings.barName = barName;
    settings.paypalMeTemplate = paypalMeTemplate;
    settings.iban = iban;
    settings.accountHolder = accountHolder;
    settings.invoiceDueDays = request.invoiceDueDays();

    if (request.emailFromName() != null) {
      String fromName = MoneyUtils.sanitizeHeader(request.emailFromName());
      if (fromName.isEmpty() || fromName.length() > MAX_EMAIL_FROM_NAME_LENGTH) {
        throw AppException.badRequest(
            "invalid_email_from_name",
            "Absendername muss zwischen 1 und "
                + MAX_EMAIL_FROM_NAME_LENGTH
                + " Zeichen lang sein");
      }
      settings.emailFromName = fromName;
    }

    if (request.emailIntro() != null) {
      String intro = normalizeMultiline(request.emailIntro(), "emailIntro", MAX_EMAIL_INTRO_LENGTH);
      settings.emailIntro = intro;
    }

    String pinAction = "unchanged";
    if (clearPin) {
      settings.kioskPinHash = null;
      pinAction = "cleared";
    } else if (setPin) {
      settings.kioskPinHash = KioskPinHasher.hash(request.newKioskPin());
      pinAction = "updated";
    }

    em.flush();

    activityLogWriter.record(
        "SYSTEM",
        "SETTINGS_UPDATED",
        actorUserId,
        null,
        "Einstellungen aktualisiert",
        "{\"invoiceDueDays\":" + settings.invoiceDueDays + ",\"kioskPin\":\"" + pinAction + "\"}",
        "APP");

    LOG.infof(
        "settings_updated actorUserId=%d invoiceDueDays=%d kioskPin=%s",
        actorUserId, settings.invoiceDueDays, pinAction);

    return BarSettingsDTO.from(settings);
  }

  private static String requireTrimmedLength(String raw, String field, int min, int max) {
    if (raw == null || containsControlChar(raw)) {
      throw AppException.badRequest(
          "invalid_" + field,
          fieldLabel(field) + " muss zwischen " + min + " und " + max + " Zeichen lang sein");
    }
    String trimmed = raw.trim();
    if (trimmed.length() < min || trimmed.length() > max) {
      throw AppException.badRequest(
          "invalid_" + field,
          fieldLabel(field) + " muss zwischen " + min + " und " + max + " Zeichen lang sein");
    }
    return trimmed;
  }

  private static String normalizeOptional(String raw, String field, int max) {
    if (raw == null) {
      return "";
    }
    if (containsControlChar(raw)) {
      throw AppException.badRequest(
          "invalid_" + field, fieldLabel(field) + " enthält ungültige Zeichen");
    }
    String trimmed = raw.trim();
    if (trimmed.length() > max) {
      throw AppException.badRequest(
          "invalid_" + field, fieldLabel(field) + " darf höchstens " + max + " Zeichen lang sein");
    }
    return trimmed;
  }

  private static String normalizeMultiline(String raw, String field, int max) {
    if (raw.indexOf('\0') >= 0) {
      throw AppException.badRequest(
          "invalid_" + field, fieldLabel(field) + " enthält ungültige Zeichen");
    }
    String trimmed = raw.trim();
    if (trimmed.length() > max) {
      throw AppException.badRequest(
          "invalid_" + field, fieldLabel(field) + " darf höchstens " + max + " Zeichen lang sein");
    }
    return trimmed;
  }

  private static String fieldLabel(String field) {
    return switch (field) {
      case "barName" -> "Barname";
      case "paypalMeTemplate" -> "PayPal-Link";
      case "iban" -> "IBAN";
      case "accountHolder" -> "Kontoinhaber";
      case "emailIntro" -> "E-Mail-Einleitung";
      default -> field;
    };
  }

  private static boolean containsControlChar(String s) {
    for (int i = 0; i < s.length(); i++) {
      char c = s.charAt(i);
      if (c <= 0x1F || c == 0x7F) {
        return true;
      }
    }
    return false;
  }
}
