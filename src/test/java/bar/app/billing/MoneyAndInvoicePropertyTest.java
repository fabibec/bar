package bar.app.billing;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import java.util.Arrays;
import java.util.List;
import net.jqwik.api.Arbitraries;
import net.jqwik.api.Arbitrary;
import net.jqwik.api.Example;
import net.jqwik.api.ForAll;
import net.jqwik.api.Property;
import net.jqwik.api.Provide;
import net.jqwik.api.constraints.IntRange;
import net.jqwik.api.constraints.LongRange;

class MoneyAndInvoicePropertyTest {

  @Property
  void formatEurUsesExactIntegerMath(
      @ForAll @LongRange(min = -10_000_000L, max = 10_000_000L) long cents) {
    String formatted = MoneyUtils.formatEur(cents);
    assertTrue(formatted.endsWith(" €"), "Expected EUR suffix: " + formatted);
    if (cents < 0) {
      assertTrue(formatted.startsWith("-"), "Expected minus sign: " + formatted);
    } else {
      assertFalse(formatted.startsWith("-"), "Unexpected minus sign: " + formatted);
    }
    String numeric = formatted.substring(cents < 0 ? 1 : 0, formatted.length() - 2);
    String[] parts = numeric.split(",");
    assertEquals(2, parts.length);
    assertEquals(2, parts[1].length());
    long reconstructed = Long.parseLong(parts[0]) * 100L + Long.parseLong(parts[1]);
    assertEquals(Math.abs(cents), reconstructed);
  }

  @Example
  void formatEurKnownValues() {
    assertEquals("0,00 €", MoneyUtils.formatEur(0));
    assertEquals("0,05 €", MoneyUtils.formatEur(5));
    assertEquals("12,50 €", MoneyUtils.formatEur(1250));
    assertEquals("-2,00 €", MoneyUtils.formatEur(-200));
    assertEquals("-0,09 €", MoneyUtils.formatEur(-9));
    assertEquals("-92233720368547758,08 €", MoneyUtils.formatEur(Long.MIN_VALUE));
    assertEquals("92233720368547758,07 €", MoneyUtils.formatEur(Long.MAX_VALUE));
  }

  @Property
  void safeSumCentsMatchesExactLongSumWhenInRange(@ForAll("smallCentLists") List<Integer> values) {
    long expected = 0L;
    for (int v : values) {
      expected += v;
    }
    assertEquals(Math.toIntExact(expected), MoneyUtils.safeSumCents(values));
  }

  @Example
  void safeSumCentsThrowsOnOverflow() {
    assertThrows(
        ArithmeticException.class, () -> MoneyUtils.safeSumCents(List.of(Integer.MAX_VALUE, 1)));
    assertThrows(
        ArithmeticException.class, () -> MoneyUtils.safeSumCents(List.of(Integer.MIN_VALUE, -1)));
  }

  @Example
  void safeSumCentsRejectsNulls() {
    assertThrows(IllegalArgumentException.class, () -> MoneyUtils.safeSumCents(null));
    assertThrows(
        IllegalArgumentException.class, () -> MoneyUtils.safeSumCents(Arrays.asList(100, null)));
  }

  @Property
  void paypalUrlAppendsAmountForValidTemplates(
      @ForAll("validHandles") String handle,
      @ForAll @IntRange(min = 1, max = 500_000) int amountCents) {
    String url =
        MoneyUtils.buildPaypalUrl("https://paypal.me/" + handle, amountCents, "BAR-2026-0001");
    String expectedAmount = String.format("%d.%02d", amountCents / 100, amountCents % 100);
    assertEquals("https://paypal.me/" + handle + "/" + expectedAmount + "EUR", url);
  }

  @Example
  void paypalUrlSupportsWwwAndPlaceholders() {
    assertEquals(
        "https://www.paypal.me/homebar/12.50EUR",
        MoneyUtils.buildPaypalUrl("https://www.paypal.me/homebar/", 1250, "BAR-2026-0001"));
    assertEquals(
        "https://paypal.me/homebar/12.50?note=BAR-2026-0001",
        MoneyUtils.buildPaypalUrl(
            "https://paypal.me/homebar/{amount}?note={invoice}", 1250, "BAR-2026-0001"));
    assertEquals(
        "https://paypal.me/homebar/2.05?note=BAR-2026-0002",
        MoneyUtils.buildPaypalUrl(
            "https://paypal.me/homebar/{amount}?note={note}", 205, "BAR-2026-0002"));
  }

  @Example
  void paypalUrlRejectsDangerousOrInvalidTemplates() {
    assertEquals("", MoneyUtils.buildPaypalUrl(null, 100, "BAR-2026-0001"));
    assertEquals("", MoneyUtils.buildPaypalUrl("", 100, "BAR-2026-0001"));
    assertEquals("", MoneyUtils.buildPaypalUrl("http://paypal.me/homebar", 100, "BAR-2026-0001"));
    assertEquals("", MoneyUtils.buildPaypalUrl("javascript:alert(1)", 100, "BAR-2026-0001"));
    assertEquals(
        "", MoneyUtils.buildPaypalUrl("https://evil.example/paypal.me/x", 100, "BAR-2026-0001"));
    assertEquals(
        "", MoneyUtils.buildPaypalUrl("https://paypal.me.evil.example/x", 100, "BAR-2026-0001"));
    assertEquals(
        "", MoneyUtils.buildPaypalUrl("https://user@paypal.me/homebar", 100, "BAR-2026-0001"));
    assertEquals(
        "", MoneyUtils.buildPaypalUrl("https://paypal.me:8443/homebar", 100, "BAR-2026-0001"));
    assertEquals(
        "",
        MoneyUtils.buildPaypalUrl(
            "https://paypal.me/homebar\r\nX-Injected: 1", 100, "BAR-2026-0001"));
    assertEquals(
        "", MoneyUtils.buildPaypalUrl("https://paypal.me/homebar\n", 100, "BAR-2026-0001"));
    assertEquals("", MoneyUtils.buildPaypalUrl("https://paypal.me/", 100, "BAR-2026-0001"));
    assertEquals(
        "", MoneyUtils.buildPaypalUrl("https://paypal.me/homebar/../evil", 100, "BAR-2026-0001"));
    assertEquals(
        "", MoneyUtils.buildPaypalUrl("https://paypal.me//evil.example", 100, "BAR-2026-0001"));
    assertEquals("", MoneyUtils.buildPaypalUrl("https://paypal.me/homebar", 0, "BAR-2026-0001"));
    assertEquals("", MoneyUtils.buildPaypalUrl("https://paypal.me/homebar", -50, "BAR-2026-0001"));
  }

  @Property
  void escapeHtmlNeutralizesScriptAndMarkup(@ForAll String raw) {
    String escaped = MoneyUtils.escapeHtml(raw);
    assertFalse(escaped.contains("<"));
    assertFalse(escaped.contains(">"));
    assertFalse(escaped.contains("\""));
    assertFalse(escaped.contains("'"));
  }

  @Example
  void escapeHtmlEscapesExactEntities() {
    assertEquals("", MoneyUtils.escapeHtml(null));
    assertEquals(
        "&lt;script&gt;alert(&quot;x&quot; &amp; &#39;y&#39;)&lt;/script&gt;",
        MoneyUtils.escapeHtml("<script>alert(\"x\" & 'y')</script>"));
  }

  @Property
  void sanitizeHeaderRemovesControlCharacters(@ForAll String raw) {
    String sanitized = MoneyUtils.sanitizeHeader(raw);
    for (int i = 0; i < sanitized.length(); i++) {
      char c = sanitized.charAt(i);
      assertFalse(c == '\r' || c == '\n' || c == '\0' || c < 0x20 || c == 0x7F);
    }
  }

  @Example
  void sanitizeHeaderStripsCrlfInjection() {
    assertEquals(
        "Rechnung BAR-2026-0001Bcc: attacker@evil.test",
        MoneyUtils.sanitizeHeader("Rechnung BAR-2026-0001\r\nBcc: attacker@evil.test\0"));
  }

  @Example
  void isValidEmailChecksStrictRules() {
    assertTrue(MoneyUtils.isValidEmail("alice@example.org"));
    assertTrue(MoneyUtils.isValidEmail("first.last+tag@sub.example.de"));
    assertFalse(MoneyUtils.isValidEmail(null));
    assertFalse(MoneyUtils.isValidEmail(""));
    assertFalse(MoneyUtils.isValidEmail("alice@example.org\r\nBcc: evil@test.de"));
    assertFalse(MoneyUtils.isValidEmail("alice @example.org"));
    assertFalse(MoneyUtils.isValidEmail("alice@example"));
    assertFalse(MoneyUtils.isValidEmail("@example.org"));
    assertFalse(MoneyUtils.isValidEmail("alice@.org"));
    assertFalse(MoneyUtils.isValidEmail("alice..bob@example.org"));
    assertFalse(MoneyUtils.isValidEmail("a".repeat(250) + "@b.de"));
  }

  @Provide
  Arbitrary<List<Integer>> smallCentLists() {
    return Arbitraries.integers().between(-100_000, 100_000).list().ofMaxSize(50);
  }

  @Provide
  Arbitrary<String> validHandles() {
    return Arbitraries.strings()
        .withCharRange('a', 'z')
        .withCharRange('0', '9')
        .ofMinLength(3)
        .ofMaxLength(20);
  }
}
