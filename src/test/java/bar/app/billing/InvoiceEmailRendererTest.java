package bar.app.billing;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import bar.app.settings.BarSettings;
import java.time.Instant;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.jupiter.api.Test;

class InvoiceEmailRendererTest {

  private static final Pattern HTTP_URL_PATTERN =
      Pattern.compile("https?://[^\\s\"'<>]+", Pattern.CASE_INSENSITIVE);

  private static BarSettings settings(
      String barName, String emailIntro, String iban, String accountHolder) {
    BarSettings s = new BarSettings();
    s.barName = barName;
    s.emailIntro = emailIntro;
    s.iban = iban;
    s.accountHolder = accountHolder;
    return s;
  }

  private static InvoiceDetailDTO invoice(
      String invoiceNumber,
      String recipientName,
      int totalCents,
      int paidCents,
      int remainingCents,
      LocalDate dueDate,
      String note,
      List<InvoiceLineItemDTO> lineItems) {
    return new InvoiceDetailDTO(
        1L,
        invoiceNumber,
        10L,
        recipientName,
        "member@example.org",
        remainingCents == 0 ? "PAID" : "OPEN",
        totalCents,
        paidCents,
        remainingCents,
        dueDate,
        note,
        "QUEUED",
        null,
        1L,
        Instant.parse("2026-05-01T12:00:00Z"),
        null,
        null,
        lineItems,
        List.of(),
        List.of(),
        "",
        "",
        "");
  }

  @Test
  void rendersFullUnpaidInvoiceWithNavyHeaderHeroItemsAndPaymentBlocks() {
    List<InvoiceLineItemDTO> items =
        List.of(
            new InvoiceLineItemDTO("Helles", 2, 350, 700),
            new InvoiceLineItemDTO("Spezi", 2, 275, 550));
    InvoiceDetailDTO dto =
        invoice(
            "BAR-2026-0042",
            "Max Mustermann",
            1250,
            0,
            1250,
            LocalDate.of(2026, 5, 15),
            "Vielen Dank!\nBitte zeitnah begleichen.",
            items);
    BarSettings barSettings =
        settings(
            "Vereinsbar",
            "Hier ist deine Monatsabrechnung.",
            "DE89 3704 0044 0532 0130 00",
            "Vereinsbar e.V.");
    String paypalUrl = "https://paypal.me/vereinsbar/12.50EUR";

    InvoiceEmailRenderer.RenderedEmail rendered =
        InvoiceEmailRenderer.render(dto, barSettings, paypalUrl);

    assertEquals("Vereinsbar – Rechnung BAR-2026-0042 (12,50 €)", rendered.subject());

    String html = rendered.htmlBody();
    // Preheader snippet
    assertTrue(html.contains("display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;"));
    assertTrue(html.contains("Rechnung BAR-2026-0042 · Offener Betrag 12,50 €"));

    // Canvas, card & midnight-navy header with amber accent dot and due pill
    assertTrue(html.contains("#f4f4f5"));
    assertTrue(html.contains("max-width:580px"));
    assertTrue(html.contains("border-radius:16px"));
    assertTrue(html.contains("#0f224a"));
    assertTrue(html.contains("#f59e0b"));
    assertTrue(html.contains("Vereinsbar"));
    assertTrue(html.contains("Rechnung BAR-2026-0042"));
    assertTrue(html.contains("Fällig bis 15.05.2026"));

    // Greeting, intro & hero amount box
    assertTrue(html.contains("Hallo Max Mustermann,"));
    assertTrue(html.contains("Hier ist deine Monatsabrechnung."));
    assertTrue(html.contains("OFFENER BETRAG"));
    assertTrue(html.contains("12,50 €"));
    assertTrue(html.contains("tabular-nums"));

    // Itemized line items table
    assertTrue(html.contains("POSITIONEN"));
    assertTrue(html.contains("Getränk"));
    assertTrue(html.contains("Menge"));
    assertTrue(html.contains("Betrag"));
    assertTrue(html.contains("Helles"));
    assertTrue(html.contains("2 &times; 3,50 €"));
    assertTrue(html.contains("7,00 €"));
    assertTrue(html.contains("Spezi"));
    assertTrue(html.contains("2 &times; 2,75 €"));
    assertTrue(html.contains("5,50 €"));

    // Totals summary (no partial payment row)
    assertTrue(html.contains("Gesamt"));
    assertFalse(html.contains("Bereits bezahlt"));
    assertTrue(html.contains("Zu zahlen"));

    // Note callout with navy accent bar
    assertTrue(html.contains("border-left:3px solid #0f224a"));
    assertTrue(html.contains("Vielen Dank!<br>Bitte zeitnah begleichen."));

    // PayPal CTA & URL fallback
    assertTrue(html.contains("Mit PayPal bezahlen"));
    assertTrue(html.contains("href=\"https://paypal.me/vereinsbar/12.50EUR\""));
    assertTrue(html.contains(">https://paypal.me/vereinsbar/12.50EUR</a>"));

    // Bank transfer block
    assertTrue(html.contains("ÜBERWEISUNG"));
    assertTrue(html.contains("Empfänger"));
    assertTrue(html.contains("Vereinsbar e.V."));
    assertTrue(html.contains("IBAN"));
    assertTrue(html.contains("DE89 3704 0044 0532 0130 00"));
    assertTrue(html.contains("Verwendungszweck"));

    // Footer
    assertTrue(html.contains("Automatisch erstellt von Vereinsbar"));

    // Plain-text fallback
    String text = rendered.textBody();
    assertTrue(text.contains("Vereinsbar - Rechnung BAR-2026-0042"));
    assertTrue(text.contains("Hallo Max Mustermann,"));
    assertTrue(text.contains("- Helles: 2 x 3,50 € = 7,00 €"));
    assertTrue(text.contains("Gesamt: 12,50 €"));
    assertTrue(text.contains("Zu zahlen: 12,50 €"));
    assertTrue(text.contains("Fällig bis: 15.05.2026"));
    assertTrue(text.contains("Hinweis: Vielen Dank!\nBitte zeitnah begleichen."));
    assertTrue(text.contains("PayPal: https://paypal.me/vereinsbar/12.50EUR"));
    assertTrue(text.contains("Empfänger: Vereinsbar e.V."));
    assertTrue(text.contains("IBAN: DE89 3704 0044 0532 0130 00"));
    assertTrue(text.contains("Verwendungszweck: BAR-2026-0042"));
    assertFalse(text.contains("<html"));
  }

  @Test
  void rendersPartialPaymentWithGreenPaidRowAndAccurateRemainingAmount() {
    InvoiceDetailDTO dto =
        invoice(
            "BAR-2026-0043",
            "Erika Muster",
            1250,
            400,
            850,
            LocalDate.of(2026, 5, 20),
            "",
            List.of(new InvoiceLineItemDTO("Weizen", 5, 250, 1250)));
    BarSettings barSettings = settings("Die Bar", "Deine Abrechnung.", "", "");

    InvoiceEmailRenderer.RenderedEmail rendered =
        InvoiceEmailRenderer.render(dto, barSettings, "https://paypal.me/diebar/8.50EUR");

    String html = rendered.htmlBody();
    assertTrue(html.contains("OFFENER BETRAG"));
    assertTrue(html.contains("#16a34a"));
    assertTrue(html.contains("Bereits bezahlt"));
    assertTrue(html.contains("4,00 €"));
    assertTrue(html.contains("8,50 €"));
    assertTrue(html.contains("Mit PayPal bezahlen"));

    String text = rendered.textBody();
    assertTrue(text.contains("Gesamt: 12,50 €"));
    assertTrue(text.contains("Bereits bezahlt: 4,00 €"));
    assertTrue(text.contains("Zu zahlen: 8,50 €"));
  }

  @Test
  void rendersPaidInvoiceWithGreenStatusPillAndOmitsPaypalCta() {
    InvoiceDetailDTO dto =
        invoice(
            "BAR-2026-0044",
            "Lukas",
            850,
            850,
            0,
            LocalDate.of(2026, 5, 20),
            "",
            List.of(new InvoiceLineItemDTO("Pils", 2, 425, 850)));
    BarSettings barSettings = settings("Die Bar", "Danke für deine Zahlung!", "", "");

    InvoiceEmailRenderer.RenderedEmail rendered =
        InvoiceEmailRenderer.render(dto, barSettings, "https://paypal.me/diebar/8.50EUR");

    String html = rendered.htmlBody();
    assertTrue(html.contains("Bezahlt"));
    assertTrue(html.contains("STATUS: BEZAHLT"));
    assertTrue(html.contains("0,00 €"));
    assertTrue(html.contains("vollständig beglichen"));
    assertFalse(html.contains("Fällig bis"));
    assertFalse(html.contains("OFFENER BETRAG"));
    assertFalse(html.contains("Mit PayPal bezahlen"));
    assertFalse(html.contains("paypal.me"));

    String text = rendered.textBody();
    assertTrue(text.contains("Bezahlt"));
    assertTrue(text.contains("Bereits bezahlt: 8,50 €"));
    assertTrue(text.contains("Zu zahlen: 0,00 €"));
    assertFalse(text.contains("PayPal:"));
    assertFalse(text.contains("Fällig bis:"));
  }

  @Test
  void handlesMissingOptionalFieldsCleanly() {
    InvoiceDetailDTO dto = invoice("BAR-2026-0045", "Sam", 300, 0, 300, null, null, List.of());
    BarSettings barSettings = settings("   ", null, "", "");

    InvoiceEmailRenderer.RenderedEmail rendered = InvoiceEmailRenderer.render(dto, barSettings, "");

    String html = rendered.htmlBody();
    assertTrue(html.contains("Die Bar"));
    assertTrue(html.contains("Hier ist deine aktuelle Getränkeabrechnung."));
    assertTrue(html.contains("Rechnung BAR-2026-0045"));
    assertTrue(html.contains("3,00 €"));
    assertFalse(html.contains("Fällig bis"));
    assertFalse(html.contains("POSITIONEN"));
    assertFalse(html.contains("Mit PayPal bezahlen"));
    assertFalse(html.contains("ÜBERWEISUNG"));
    assertFalse(html.contains("border-left:3px solid #0f224a"));
    assertFalse(html.contains("null"));

    String text = rendered.textBody();
    assertTrue(text.contains("Die Bar - Rechnung BAR-2026-0045"));
    assertFalse(text.contains("Fällig bis:"));
    assertFalse(text.contains("Positionen:"));
    assertFalse(text.contains("Hinweis:"));
    assertFalse(text.contains("PayPal:"));
    assertFalse(text.contains("Überweisung:"));
  }

  @Test
  void escapesXssAndStripsHeaderInjectionAcrossAllDynamicFields() {
    String xssQuote = "\" onmouseover='alert(1)'";
    InvoiceDetailDTO dto =
        invoice(
            "BAR-2026-<script>\r\nBcc:a@b.de\0",
            "<img src=x onerror=alert(1)>\r\nX-Inject:1\0",
            500,
            0,
            500,
            LocalDate.of(2026, 6, 1),
            "Note <script>alert(1)</script> " + xssQuote + "\r\nLine2\0",
            List.of(
                new InvoiceLineItemDTO(
                    "<img src=x onerror=\"alert('drink')\">\r\n\0", 1, 500, 500)));
    BarSettings barSettings =
        settings(
            "Bar <script>x</script> \"'\r\nBcc:evil@test\0",
            "Intro <img src=x onerror=alert(2)> \"'\r\nSecond\0",
            "DE89<script>\r\nInject\0",
            "Holder <img src=x onerror=alert(3)> \"'\r\nInject\0");

    InvoiceEmailRenderer.RenderedEmail rendered = InvoiceEmailRenderer.render(dto, barSettings, "");

    // Subject must never contain CR, LF, or NUL
    assertFalse(rendered.subject().contains("\r"));
    assertFalse(rendered.subject().contains("\n"));
    assertFalse(rendered.subject().contains("\0"));

    String html = rendered.htmlBody();
    String htmlLower = html.toLowerCase(Locale.ROOT);
    assertFalse(htmlLower.contains("<script"));
    assertFalse(htmlLower.contains("<img"));
    assertFalse(htmlLower.contains("<img src=x onerror="));
    assertFalse(htmlLower.contains("\" onmouseover="));
    assertFalse(html.contains("\r\n"));
    assertFalse(html.contains("\r"));
    assertFalse(html.contains("\0"));

    // Verify escaped payloads are present as literal text
    assertTrue(html.contains("&lt;script&gt;alert(1)&lt;/script&gt;"));
    assertTrue(html.contains("&lt;img src=x onerror=&quot;alert(&#39;drink&#39;)&quot;&gt;"));
    assertTrue(html.contains("&quot; onmouseover=&#39;alert(1)&#39;"));

    String text = rendered.textBody();
    assertFalse(text.contains("\r\n"));
    assertFalse(text.contains("\r"));
    assertFalse(text.contains("\0"));
  }

  @Test
  void containsZeroScriptsAndOnlyExplicitPaypalExternalUrl() {
    String paypalUrl = "https://paypal.me/testbar/8.50EUR";
    InvoiceDetailDTO dto =
        invoice(
            "BAR-2026-0099",
            "Alice",
            850,
            0,
            850,
            LocalDate.of(2026, 6, 15),
            "Danke",
            List.of(new InvoiceLineItemDTO("Limo", 2, 425, 850)));
    BarSettings barSettings = settings("Test Bar", "Hallo!", "DE89370400440532013000", "Bar e.V.");

    InvoiceEmailRenderer.RenderedEmail rendered =
        InvoiceEmailRenderer.render(dto, barSettings, paypalUrl);

    String html = rendered.htmlBody();
    String htmlLower = html.toLowerCase(Locale.ROOT);
    assertFalse(htmlLower.contains("<script"));
    assertFalse(htmlLower.contains("<link"));
    assertFalse(htmlLower.contains("<img"));
    assertFalse(htmlLower.contains("@import"));

    Matcher matcher = HTTP_URL_PATTERN.matcher(html);
    List<String> urls = new ArrayList<>();
    while (matcher.find()) {
      urls.add(matcher.group());
    }
    assertFalse(urls.isEmpty(), "Expected explicit PayPal URL to be present");
    for (String url : urls) {
      assertEquals(paypalUrl, url, "Unexpected external URL in email HTML: " + url);
    }

    // Unsafe or non-HTTPS PayPal URLs must be rejected
    for (String malicious :
        List.of(
            "javascript:alert(1)",
            "http://evil.example/pay",
            "https://paypal.me/test\r\nX-Injected: 1",
            "data:text/html,<script>alert(1)</script>")) {
      InvoiceEmailRenderer.RenderedEmail unsafe =
          InvoiceEmailRenderer.render(dto, barSettings, malicious);
      assertFalse(
          unsafe.htmlBody().contains("Mit PayPal bezahlen"),
          "Unsafe PayPal URL should not render CTA: " + malicious);
      assertFalse(unsafe.htmlBody().toLowerCase(Locale.ROOT).contains("javascript:"));
      assertFalse(unsafe.textBody().contains("PayPal:"));
    }
  }
}
