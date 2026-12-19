package bar.app.kiosk.service;

import jakarta.enterprise.context.ApplicationScoped;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.Iterator;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

@ApplicationScoped
public class PinRateLimiter {

  public static final int DEFAULT_MAX_FAILURES = 5;
  public static final Duration DEFAULT_WINDOW = Duration.ofMinutes(5);
  private static final int MAX_TRACKED_KEYS = 10_000;

  private final int maxFailures;
  private final Duration window;
  private final Clock clock;
  private final ConcurrentHashMap<String, Deque<Instant>> failures = new ConcurrentHashMap<>();

  public PinRateLimiter() {
    this(DEFAULT_MAX_FAILURES, DEFAULT_WINDOW, Clock.systemUTC());
  }

  public PinRateLimiter(int maxFailures, Duration window, Clock clock) {
    this.maxFailures = maxFailures;
    this.window = window;
    this.clock = clock;
  }

  public int maxFailures() {
    return maxFailures;
  }

  public boolean isBlocked(String key) {
    Instant cutoff = clock.instant().minus(window);
    Deque<Instant> deque = failures.get(key);
    if (deque == null) {
      return false;
    }
    synchronized (deque) {
      prune(deque, cutoff);
      if (deque.isEmpty()) {
        failures.remove(key, deque);
        return false;
      }
      return deque.size() >= maxFailures;
    }
  }

  public int recordFailure(String key) {
    Instant now = clock.instant();
    Instant cutoff = now.minus(window);
    evictExpiredIfOversized(cutoff);

    Deque<Instant> deque = failures.computeIfAbsent(key, k -> new ArrayDeque<>());
    synchronized (deque) {
      prune(deque, cutoff);
      deque.addLast(now);
      return Math.max(0, maxFailures - deque.size());
    }
  }

  public void clear(String key) {
    failures.remove(key);
  }

  private void prune(Deque<Instant> deque, Instant cutoff) {
    while (!deque.isEmpty() && deque.peekFirst().isBefore(cutoff)) {
      deque.pollFirst();
    }
  }

  private void evictExpiredIfOversized(Instant cutoff) {
    if (failures.size() < MAX_TRACKED_KEYS) {
      return;
    }
    Iterator<Map.Entry<String, Deque<Instant>>> it = failures.entrySet().iterator();
    while (it.hasNext()) {
      Map.Entry<String, Deque<Instant>> entry = it.next();
      Deque<Instant> deque = entry.getValue();
      synchronized (deque) {
        prune(deque, cutoff);
        if (deque.isEmpty()) {
          it.remove();
        }
      }
    }
  }
}
