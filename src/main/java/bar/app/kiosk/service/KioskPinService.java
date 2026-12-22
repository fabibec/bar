package bar.app.kiosk.service;

import bar.app.common.AppException;
import bar.app.common.KioskPinHasher;
import bar.app.kiosk.dto.VerifyPinResponse;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
import java.util.List;
import org.jboss.logging.Logger;

@ApplicationScoped
public class KioskPinService {

  private static final Logger LOG = Logger.getLogger(KioskPinService.class);

  private final EntityManager em;
  private final PinRateLimiter rateLimiter;

  @Inject
  public KioskPinService(EntityManager em, PinRateLimiter rateLimiter) {
    this.em = em;
    this.rateLimiter = rateLimiter;
  }

  public VerifyPinResponse verify(String pin, Long callerUserId, String clientIp) {
    String hash = loadConfiguredPinHash();
    return verifyPin(pin, hash, callerUserId, clientIp, rateLimiter);
  }

  public static VerifyPinResponse verifyPin(
      String pin, String storedHash, Long callerUserId, String clientIp, PinRateLimiter limiter) {
    String safeIp = (clientIp == null || clientIp.isBlank()) ? "unknown" : clientIp.trim();
    String key = (callerUserId == null ? "anon" : callerUserId) + "|" + safeIp;

    if (storedHash == null || storedHash.isBlank()) {
      LOG.debugf("event=kiosk_pin_verify outcome=unconfigured userId=%s", callerUserId);
      return VerifyPinResponse.unconfigured();
    }

    if (limiter.isBlocked(key)) {
      LOG.warnf("event=kiosk_pin_verify outcome=rate_limited userId=%s", callerUserId);
      throw AppException.tooManyRequests(
          "pin_rate_limited", "Zu viele falsche PIN-Eingaben. Bitte versuche es später erneut.");
    }

    // Never log the PIN or stored hash.
    boolean matches = KioskPinHasher.verify(pin, storedHash);
    if (matches) {
      limiter.clear(key);
      LOG.infof("event=kiosk_pin_verify outcome=valid userId=%s", callerUserId);
      return VerifyPinResponse.success();
    }

    int remaining = limiter.recordFailure(key);
    if (remaining <= 0) {
      LOG.warnf(
          "event=kiosk_pin_verify outcome=rate_limited userId=%s attemptsRemaining=0",
          callerUserId);
      throw AppException.tooManyRequests(
          "pin_rate_limited", "Zu viele falsche PIN-Eingaben. Bitte versuche es später erneut.");
    }

    LOG.warnf(
        "event=kiosk_pin_verify outcome=invalid userId=%s attemptsRemaining=%d",
        callerUserId, remaining);
    return VerifyPinResponse.failure(remaining);
  }

  private String loadConfiguredPinHash() {
    List<String> rows =
        em.createNativeQuery("SELECT kiosk_pin_hash FROM bar_settings WHERE id = 1", String.class)
            .getResultList();
    if (rows.isEmpty() || rows.getFirst() == null) {
      return null;
    }
    return rows.getFirst();
  }
}
