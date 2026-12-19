package bar.app.kiosk;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import bar.app.common.AppException;
import bar.app.common.KioskPinHasher;
import bar.app.kiosk.dto.VerifyPinResponse;
import bar.app.kiosk.service.KioskPinService;
import bar.app.kiosk.service.PinRateLimiter;
import jakarta.ws.rs.core.Response;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.concurrent.atomic.AtomicReference;
import org.junit.jupiter.api.Test;

class KioskPinServiceTest {

  private static final String TEST_PIN = "4321";
  private static final String TEST_HASH = KioskPinHasher.hash(TEST_PIN);

  private static class MutableClock extends Clock {
    private final AtomicReference<Instant> current;

    MutableClock(Instant initial) {
      this.current = new AtomicReference<>(initial);
    }

    void advance(Duration d) {
      current.updateAndGet(t -> t.plus(d));
    }

    @Override
    public ZoneOffset getZone() {
      return ZoneOffset.UTC;
    }

    @Override
    public Clock withZone(java.time.ZoneId zone) {
      return this;
    }

    @Override
    public Instant instant() {
      return current.get();
    }
  }

  @Test
  void returnsValidUnconfiguredWhenNoPinHashIsStored() {
    MutableClock clock = new MutableClock(Instant.parse("2026-06-01T12:00:00Z"));
    PinRateLimiter limiter = new PinRateLimiter(5, Duration.ofMinutes(5), clock);

    VerifyPinResponse nullHash = KioskPinService.verifyPin(null, null, 1L, "10.0.0.1", limiter);
    assertTrue(nullHash.valid());
    assertFalse(nullHash.pinConfigured());
    assertNull(nullHash.attemptsRemaining());

    VerifyPinResponse blankHash = KioskPinService.verifyPin("0000", "   ", 1L, "10.0.0.1", limiter);
    assertTrue(blankHash.valid());
    assertFalse(blankHash.pinConfigured());
  }

  @Test
  void acceptsValidPinAndRejectsWrongPinWithAttemptsRemaining() {
    MutableClock clock = new MutableClock(Instant.parse("2026-06-01T12:00:00Z"));
    PinRateLimiter limiter = new PinRateLimiter(5, Duration.ofMinutes(5), clock);

    VerifyPinResponse ok = KioskPinService.verifyPin(TEST_PIN, TEST_HASH, 1L, "10.0.0.1", limiter);
    assertTrue(ok.valid());
    assertTrue(ok.pinConfigured());

    VerifyPinResponse wrong = KioskPinService.verifyPin("0000", TEST_HASH, 1L, "10.0.0.1", limiter);
    assertFalse(wrong.valid());
    assertTrue(wrong.pinConfigured());
    assertEquals(4, wrong.attemptsRemaining());
  }

  @Test
  void rateLimitsWith429AfterFiveFailuresAndClearsOnExpiryOrSuccess() {
    MutableClock clock = new MutableClock(Instant.parse("2026-06-01T12:00:00Z"));
    PinRateLimiter limiter = new PinRateLimiter(5, Duration.ofMinutes(5), clock);

    for (int i = 1; i <= 4; i++) {
      VerifyPinResponse resp =
          KioskPinService.verifyPin("9999", TEST_HASH, 1L, "10.0.0.2", limiter);
      assertFalse(resp.valid());
      assertEquals(5 - i, resp.attemptsRemaining());
    }

    // 5th failure hits limit -> 429 TOO_MANY_REQUESTS
    AppException fifth =
        assertThrows(
            AppException.class,
            () -> KioskPinService.verifyPin("9999", TEST_HASH, 1L, "10.0.0.2", limiter));
    assertEquals(Response.Status.TOO_MANY_REQUESTS, fifth.status());
    assertFalse(fifth.getMessage().contains("9999"));

    // Even valid PIN is blocked while window is active
    AppException blocked =
        assertThrows(
            AppException.class,
            () -> KioskPinService.verifyPin(TEST_PIN, TEST_HASH, 1L, "10.0.0.2", limiter));
    assertEquals(Response.Status.TOO_MANY_REQUESTS, blocked.status());

    // Separate user or IP is not affected
    VerifyPinResponse otherUser =
        KioskPinService.verifyPin(TEST_PIN, TEST_HASH, 2L, "10.0.0.2", limiter);
    assertTrue(otherUser.valid());
    VerifyPinResponse otherIp =
        KioskPinService.verifyPin(TEST_PIN, TEST_HASH, 1L, "10.0.0.3", limiter);
    assertTrue(otherIp.valid());

    // After sliding window expires, valid PIN succeeds
    clock.advance(Duration.ofMinutes(5).plusSeconds(1));
    VerifyPinResponse afterExpiry =
        KioskPinService.verifyPin(TEST_PIN, TEST_HASH, 1L, "10.0.0.2", limiter);
    assertTrue(afterExpiry.valid());
  }

  @Test
  void successfulPinResetsPriorFailureCount() {
    MutableClock clock = new MutableClock(Instant.parse("2026-06-01T12:00:00Z"));
    PinRateLimiter limiter = new PinRateLimiter(5, Duration.ofMinutes(5), clock);

    for (int i = 0; i < 4; i++) {
      assertFalse(KioskPinService.verifyPin("1111", TEST_HASH, 1L, "10.0.0.5", limiter).valid());
    }
    assertTrue(KioskPinService.verifyPin(TEST_PIN, TEST_HASH, 1L, "10.0.0.5", limiter).valid());

    // Counter reset, so a new failure reports 4 attempts remaining
    VerifyPinResponse fresh = KioskPinService.verifyPin("1111", TEST_HASH, 1L, "10.0.0.5", limiter);
    assertFalse(fresh.valid());
    assertEquals(4, fresh.attemptsRemaining());
  }

  @Test
  void rejectsMalformedOrNullPinAsFailureAndCountsTowardRateLimit() {
    MutableClock clock = new MutableClock(Instant.parse("2026-06-01T12:00:00Z"));
    PinRateLimiter limiter = new PinRateLimiter(5, Duration.ofMinutes(5), clock);

    VerifyPinResponse r1 = KioskPinService.verifyPin(null, TEST_HASH, 1L, "10.0.0.6", limiter);
    assertFalse(r1.valid());
    assertEquals(4, r1.attemptsRemaining());

    VerifyPinResponse r2 = KioskPinService.verifyPin("abcd", TEST_HASH, 1L, "10.0.0.6", limiter);
    assertFalse(r2.valid());
    assertEquals(3, r2.attemptsRemaining());
  }
}
