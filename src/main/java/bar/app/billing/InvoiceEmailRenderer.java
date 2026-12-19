package bar.app.billing;

import bar.app.settings.BarSettings;
import java.net.URI;
import java.net.URISyntaxException;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Locale;
import java.util.Objects;
import java.util.Set;

/** Renders email-client-safe German HTML and plain-text invoice emails with strict escaping. */
public final class InvoiceEmailRenderer {

  private static final DateTimeFormatter DE_DATE = DateTimeFormatter.ofPattern("dd.MM.yyyy");
  private static final Set<String> ALLOWED_PAYPAL_HOSTS = Set.of("paypal.me", "www.paypal.me");
  private static final String FONT_STACK =
      "-apple-system,BlinkMacSystemFont,'Inter','Segoe UI',Roboto,'Helvetica Neue',"
          + "Arial,sans-serif";
  private static final String MONO_STACK =
      "ui-monospace,SFMono-Regular,Menlo,Monaco,Consolas,monospace";

  private InvoiceEmailRenderer() {}

  public record RenderedEmail(String subject, String htmlBody, String textBody) {}

  public static RenderedEmail render(
      InvoiceDetailDTO invoice, BarSettings settings, String paypalUrl) {
    Objects.requireNonNull(invoice, "invoice must not be null");
    Objects.requireNonNull(settings, "settings must not be null");

    String barName = sanitizeNonNull(settings.barName, "Die Bar");
    String intro =
        sanitizeMultiline(
            settings.emailIntro == null
                ? "Hier ist deine aktuelle Getränkeabrechnung."
                : settings.emailIntro);
    String invoiceNumber = MoneyUtils.sanitizeHeader(invoice.invoiceNumber());
    String recipientName = MoneyUtils.sanitizeHeader(invoice.userDisplayName());
    String dueDateText = invoice.dueDate() == null ? "" : DE_DATE.format(invoice.dueDate());
    List<InvoiceLineItemDTO> lineItems =
        invoice.lineItems() == null ? List.of() : invoice.lineItems();
    boolean paid = invoice.remainingCents() <= 0;
    String totalText = MoneyUtils.formatEur(invoice.totalCents());
    String paidText = invoice.paidCents() > 0 ? MoneyUtils.formatEur(invoice.paidCents()) : null;
    String remainingText = MoneyUtils.formatEur(invoice.remainingCents());
    String note = sanitizeMultiline(invoice.note() == null ? "" : invoice.note());
    String iban = MoneyUtils.sanitizeHeader(settings.iban);
    String accountHolder = MoneyUtils.sanitizeHeader(settings.accountHolder);
    String safePaypalUrl = paid ? "" : sanitizePaypalUrl(paypalUrl);

    String subject =
        MoneyUtils.sanitizeHeader(
            barName + " – Rechnung " + invoiceNumber + " (" + remainingText + ")");

    String htmlBody =
        buildHtml(
            barName,
            recipientName,
            intro,
            invoiceNumber,
            dueDateText,
            paid,
            lineItems,
            totalText,
            paidText,
            remainingText,
            note,
            safePaypalUrl,
            iban,
            accountHolder);

    String textBody =
        buildText(
            barName,
            recipientName,
            intro,
            invoiceNumber,
            dueDateText,
            paid,
            lineItems,
            totalText,
            paidText,
            remainingText,
            note,
            safePaypalUrl,
            iban,
            accountHolder);

    return new RenderedEmail(subject, htmlBody, textBody);
  }

  private static String buildHtml(
      String barName,
      String recipientName,
      String intro,
      String invoiceNumber,
      String dueDateText,
      boolean paid,
      List<InvoiceLineItemDTO> lineItems,
      String totalText,
      String paidText,
      String remainingText,
      String note,
      String paypalUrl,
      String iban,
      String accountHolder) {
    String escapedBarName = MoneyUtils.escapeHtml(barName);
    String escapedInvoiceNumber = MoneyUtils.escapeHtml(invoiceNumber);
    String escapedRecipientName = MoneyUtils.escapeHtml(recipientName);
    String escapedDueDate = MoneyUtils.escapeHtml(dueDateText);
    String escapedTotal = MoneyUtils.escapeHtml(totalText);
    String escapedRemaining = MoneyUtils.escapeHtml(remainingText);

    StringBuilder html = new StringBuilder(4096);
    html.append("<!DOCTYPE html>")
        .append("<html lang=\"de\"><head><meta charset=\"UTF-8\">")
        .append("<meta name=\"viewport\" content=\"width=device-width,initial-scale=1.0\">")
        .append("<title>")
        .append(escapedBarName)
        .append(" – Rechnung ")
        .append(escapedInvoiceNumber)
        .append("</title></head>")
        .append(
            "<body style=\"margin:0;padding:0;background-color:#f4f4f5;font-family:"
                + FONT_STACK
                + ";color:#09090b;-webkit-font-smoothing:antialiased;\">");

    // Hidden inbox preheader snippet
    html.append("<div style=\"display:none;max-height:0;overflow:hidden;opacity:0;mso-hide:all;\">")
        .append("Rechnung ")
        .append(escapedInvoiceNumber);
    if (paid) {
      html.append(" · Bezahlt (").append(escapedTotal).append(')');
    } else {
      html.append(" · Offener Betrag ").append(escapedRemaining);
      if (!dueDateText.isEmpty()) {
        html.append(" · Fällig bis ").append(escapedDueDate);
      }
    }
    html.append("</div>");

    // Outer canvas wrapper table (ensures background & padding in Outlook/Gmail)
    html.append(
            "<table role=\"presentation\" width=\"100%\" cellspacing=\"0\" cellpadding=\"0\""
                + " style=\"background-color:#f4f4f5;\"><tr><td style=\"padding:20px 12px;\">")
        .append(
            "<table role=\"presentation\" width=\"100%\" cellspacing=\"0\" cellpadding=\"0\""
                + " style=\"max-width:580px;margin:0 auto;table-layout:fixed;\"><tr><td>");

    // Elevated rounded card
    html.append(
        "<table role=\"presentation\" width=\"100%\" cellspacing=\"0\" cellpadding=\"0\""
            + " style=\"background-color:#ffffff;border-radius:16px;border:1px solid #e4e4e7;"
            + "overflow:hidden;border-collapse:separate;\">");

    // Midnight-navy brand header (stacked so invoice numbers never wrap badly on narrow phones)
    html.append("<tr><td style=\"background-color:#0f224a;padding:24px 24px;\">")
        .append("<div style=\"margin-bottom:8px;line-height:1.2;\">")
        .append(
            "<span style=\"display:inline-block;width:8px;height:8px;border-radius:999px;"
                + "background-color:#f59e0b;vertical-align:middle;margin-right:8px;\"></span>")
        .append(
            "<span style=\"font-size:11px;font-weight:600;letter-spacing:0.08em;"
                + "text-transform:uppercase;color:#93c5fd;vertical-align:middle;\">")
        .append(escapedBarName)
        .append("</span></div>")
        .append(
            "<h1 style=\"margin:0;font-size:21px;font-weight:700;line-height:1.3;"
                + "color:#ffffff;\">Rechnung "
                + "<span style=\"white-space:nowrap;\">")
        .append(escapedInvoiceNumber)
        .append("</span></h1>");

    if (paid) {
      html.append("<div style=\"margin-top:12px;\">")
          .append(
              "<span style=\"display:inline-block;background-color:rgba(22,163,74,0.22);"
                  + "border:1px solid rgba(134,239,172,0.45);color:#bbf7d0;font-size:12px;"
                  + "font-weight:600;line-height:1;padding:6px 12px;border-radius:999px;"
                  + "white-space:nowrap;\">Bezahlt</span></div>");
    } else if (!dueDateText.isEmpty()) {
      html.append("<div style=\"margin-top:12px;\">")
          .append(
              "<span style=\"display:inline-block;background-color:rgba(255,255,255,0.12);"
                  + "border:1px solid rgba(255,255,255,0.22);color:#e2e8f0;font-size:12px;"
                  + "font-weight:500;line-height:1;padding:6px 12px;border-radius:999px;"
                  + "white-space:nowrap;\">Fällig bis ")
          .append(escapedDueDate)
          .append("</span></div>");
    }

    html.append("</td></tr>");

    // Card body
    html.append("<tr><td style=\"padding:22px 20px;\">");

    // Greeting & intro
    html.append("<p style=\"margin:0 0 ")
        .append(intro.isEmpty() ? "22px" : "6px")
        .append(" 0;font-size:15px;font-weight:600;line-height:1.45;color:#09090b;\">Hallo ")
        .append(escapedRecipientName)
        .append(",</p>");
    if (!intro.isEmpty()) {
      html.append("<p style=\"margin:0 0 22px 0;font-size:14px;line-height:1.55;color:#52525b;\">")
          .append(MoneyUtils.escapeHtml(intro).replace("\n", "<br>"))
          .append("</p>");
    }

    // Amount summary hero box
    html.append(
            "<div style=\"background-color:#f4f4f5;border-radius:12px;border:1px solid #e4e4e7;"
                + "padding:18px 20px;margin-bottom:24px;\">")
        .append(
            "<div style=\"font-size:11px;font-weight:600;letter-spacing:0.08em;"
                + "text-transform:uppercase;color:#71717a;margin-bottom:6px;\">")
        .append(paid ? "STATUS: BEZAHLT" : "OFFENER BETRAG")
        .append("</div>")
        .append(
            "<div style=\"font-size:32px;font-weight:700;line-height:1.15;color:#09090b;"
                + "font-variant-numeric:tabular-nums;\">")
        .append(escapedRemaining)
        .append("</div>");
    if (paid) {
      html.append(
          "<div style=\"font-size:13px;font-weight:500;color:#16a34a;margin-top:6px;\">"
              + "Diese Rechnung ist vollständig beglichen.</div>");
    } else if (!dueDateText.isEmpty()) {
      html.append("<div style=\"font-size:13px;color:#71717a;margin-top:6px;\">Fällig bis ")
          .append(escapedDueDate)
          .append("</div>");
    }
    html.append("</div>");

    // Itemized line items table
    if (!lineItems.isEmpty()) {
      html.append(
              "<div style=\"font-size:11px;font-weight:600;letter-spacing:0.08em;"
                  + "text-transform:uppercase;color:#71717a;margin-bottom:10px;\">POSITIONEN</div>")
          .append(
              "<table width=\"100%\" cellspacing=\"0\" cellpadding=\"0\""
                  + " style=\"border-collapse:collapse;margin-bottom:18px;\">")
          .append("<tr>")
          .append(
              "<th align=\"left\" style=\"padding:0 8px 8px 0;border-bottom:1px solid #e4e4e7;"
                  + "font-size:11px;font-weight:600;letter-spacing:0.06em;"
                  + "text-transform:uppercase;color:#71717a;\">Getränk</th>")
          .append(
              "<th align=\"right\" style=\"padding:0 8px 8px 8px;border-bottom:1px solid #e4e4e7;"
                  + "font-size:11px;font-weight:600;letter-spacing:0.06em;"
                  + "text-transform:uppercase;color:#71717a;white-space:nowrap;\">Menge</th>")
          .append(
              "<th align=\"right\" style=\"padding:0 0 8px 8px;border-bottom:1px solid #e4e4e7;"
                  + "font-size:11px;font-weight:600;letter-spacing:0.06em;"
                  + "text-transform:uppercase;color:#71717a;white-space:nowrap;\">Betrag</th>")
          .append("</tr>");
      for (InvoiceLineItemDTO item : lineItems) {
        String label = MoneyUtils.escapeHtml(MoneyUtils.sanitizeHeader(item.label()));
        String unitPrice = MoneyUtils.escapeHtml(MoneyUtils.formatEur(item.unitPriceCents()));
        String lineTotal = MoneyUtils.escapeHtml(MoneyUtils.formatEur(item.totalCents()));
        html.append("<tr>")
            .append(
                "<td style=\"padding:11px 8px 11px 0;border-bottom:1px solid #f4f4f5;"
                    + "font-size:14px;font-weight:500;color:#09090b;\">")
            .append(label)
            .append("</td>")
            .append(
                "<td style=\"padding:11px 8px;border-bottom:1px solid #f4f4f5;"
                    + "font-size:13px;color:#71717a;text-align:right;white-space:nowrap;"
                    + "font-variant-numeric:tabular-nums;\">")
            .append(item.quantity())
            .append(" &times; ")
            .append(unitPrice)
            .append("</td>")
            .append(
                "<td style=\"padding:11px 0 11px 8px;border-bottom:1px solid #f4f4f5;"
                    + "font-size:14px;font-weight:600;color:#09090b;text-align:right;"
                    + "white-space:nowrap;font-variant-numeric:tabular-nums;\">")
            .append(lineTotal)
            .append("</td></tr>");
      }
      html.append("</table>");
    }

    // Totals summary table
    html.append(
            "<table role=\"presentation\" width=\"100%\" cellspacing=\"0\" cellpadding=\"0\""
                + " style=\"border-collapse:collapse;margin-bottom:22px;\">")
        .append("<tr><td style=\"padding:5px 0;font-size:14px;color:#52525b;\">Gesamt</td>")
        .append(
            "<td style=\"padding:5px 0;font-size:14px;color:#09090b;text-align:right;"
                + "font-variant-numeric:tabular-nums;\">")
        .append(escapedTotal)
        .append("</td></tr>");
    if (paidText != null) {
      String escapedPaid = MoneyUtils.escapeHtml(paidText);
      html.append(
              "<tr><td style=\"padding:5px 0;font-size:14px;color:#16a34a;\">Bereits bezahlt</td>")
          .append(
              "<td style=\"padding:5px 0;font-size:14px;font-weight:500;color:#16a34a;"
                  + "text-align:right;font-variant-numeric:tabular-nums;\">")
          .append(escapedPaid)
          .append("</td></tr>");
    }
    html.append(
            "<tr><td style=\"padding:12px 0 0 0;border-top:1px solid #d4d4d8;font-size:17px;"
                + "font-weight:700;color:#09090b;\">Zu zahlen</td>")
        .append(
            "<td style=\"padding:12px 0 0 0;border-top:1px solid #d4d4d8;font-size:17px;"
                + "font-weight:700;color:#09090b;text-align:right;"
                + "font-variant-numeric:tabular-nums;\">")
        .append(escapedRemaining)
        .append("</td></tr></table>");

    // Optional note callout
    if (!note.isEmpty()) {
      html.append(
              "<div style=\"margin:0 0 22px 0;padding:12px 16px;background-color:#f4f4f5;"
                  + "border-left:3px solid #0f224a;border-radius:8px;font-size:14px;"
                  + "line-height:1.5;color:#3f3f46;\">")
          .append(MoneyUtils.escapeHtml(note).replace("\n", "<br>"))
          .append("</div>");
    }

    // PayPal CTA
    if (!paypalUrl.isEmpty()) {
      String escapedUrl = MoneyUtils.escapeHtml(paypalUrl);
      html.append("<div style=\"text-align:center;margin:24px 0;\">")
          .append("<a href=\"")
          .append(escapedUrl)
          .append(
              "\" style=\"display:inline-block;background-color:#0f224a;color:#ffffff;"
                  + "text-decoration:none;font-size:15px;font-weight:600;padding:13px 28px;"
                  + "border-radius:999px;\">Mit PayPal bezahlen</a>")
          .append(
              "<div style=\"margin-top:10px;font-size:12px;line-height:1.4;color:#71717a;"
                  + "word-break:break-all;\"><a href=\"")
          .append(escapedUrl)
          .append("\" style=\"color:#71717a;text-decoration:underline;\">")
          .append(escapedUrl)
          .append("</a></div></div>");
    }

    // Bank transfer card
    if (!iban.isEmpty() || !accountHolder.isEmpty()) {
      html.append(
              "<div style=\"margin-top:20px;padding:16px 16px;background-color:#fafafa;"
                  + "border:1px solid #e4e4e7;border-radius:12px;\">")
          .append(
              "<div style=\"font-size:11px;font-weight:600;letter-spacing:0.08em;"
                  + "text-transform:uppercase;color:#71717a;margin-bottom:10px;\">"
                  + "ÜBERWEISUNG</div>");
      if (!accountHolder.isEmpty()) {
        html.append("<div style=\"margin-bottom:8px;\">")
            .append("<div style=\"font-size:11px;color:#71717a;\">Empfänger</div>")
            .append("<div style=\"font-size:13px;font-weight:500;color:#09090b;\">")
            .append(MoneyUtils.escapeHtml(accountHolder))
            .append("</div></div>");
      }
      if (!iban.isEmpty()) {
        html.append("<div style=\"margin-bottom:8px;\">")
            .append("<div style=\"font-size:11px;color:#71717a;\">IBAN</div>")
            .append(
                "<div style=\"font-size:13px;font-family:"
                    + MONO_STACK
                    + ";color:#09090b;word-break:break-all;\">")
            .append(MoneyUtils.escapeHtml(iban))
            .append("</div></div>");
      }
      html.append("<div>")
          .append("<div style=\"font-size:11px;color:#71717a;\">Verwendungszweck</div>")
          .append(
              "<div style=\"font-size:13px;font-weight:700;font-family:"
                  + MONO_STACK
                  + ";color:#09090b;word-break:break-all;\">")
          .append(escapedInvoiceNumber)
          .append("</div></div></div>");
    }

    // Close card body, card table, and add muted footer outside card
    html.append("</td></tr></table>")
        .append("<p style=\"margin:18px 0 0 0;text-align:center;font-size:12px;color:#71717a;\">")
        .append("Automatisch erstellt von ")
        .append(escapedBarName)
        .append("</p></td></tr></table></td></tr></table></body></html>");

    return html.toString();
  }

  private static String buildText(
      String barName,
      String recipientName,
      String intro,
      String invoiceNumber,
      String dueDateText,
      boolean paid,
      List<InvoiceLineItemDTO> lineItems,
      String totalText,
      String paidText,
      String remainingText,
      String note,
      String paypalUrl,
      String iban,
      String accountHolder) {
    StringBuilder text = new StringBuilder(512);
    text.append(barName).append(" - Rechnung ").append(invoiceNumber).append("\n\n");
    text.append("Hallo ").append(recipientName).append(",\n\n");
    if (!intro.isEmpty()) {
      text.append(intro).append("\n\n");
    }

    if (!lineItems.isEmpty()) {
      text.append("Positionen:\n");
      for (InvoiceLineItemDTO item : lineItems) {
        text.append("- ")
            .append(MoneyUtils.sanitizeHeader(item.label()))
            .append(": ")
            .append(item.quantity())
            .append(" x ")
            .append(MoneyUtils.formatEur(item.unitPriceCents()))
            .append(" = ")
            .append(MoneyUtils.formatEur(item.totalCents()))
            .append('\n');
      }
      text.append('\n');
    }

    text.append("Gesamt: ").append(totalText).append('\n');
    if (paidText != null) {
      text.append("Bereits bezahlt: ").append(paidText).append('\n');
    }
    text.append("Zu zahlen: ").append(remainingText).append('\n');
    if (paid) {
      text.append("Status: Bezahlt\n");
    } else if (!dueDateText.isEmpty()) {
      text.append("Fällig bis: ").append(dueDateText).append('\n');
    }
    if (!note.isEmpty()) {
      text.append("\nHinweis: ").append(note).append('\n');
    }
    if (!paypalUrl.isEmpty()) {
      text.append("\nPayPal: ").append(paypalUrl).append('\n');
    }
    if (!iban.isEmpty() || !accountHolder.isEmpty()) {
      text.append("\nÜberweisung:\n");
      if (!accountHolder.isEmpty()) {
        text.append("Empfänger: ").append(accountHolder).append('\n');
      }
      if (!iban.isEmpty()) {
        text.append("IBAN: ").append(iban).append('\n');
      }
      text.append("Verwendungszweck: ").append(invoiceNumber).append('\n');
    }
    text.append("\n-- ").append(barName).append('\n');
    return text.toString();
  }

  private static String sanitizeNonNull(String value, String fallback) {
    String sanitized = MoneyUtils.sanitizeHeader(value);
    return sanitized.isEmpty() ? fallback : sanitized;
  }

  private static String sanitizeMultiline(String value) {
    if (value == null || value.isEmpty()) {
      return "";
    }
    String normalized = value.replace("\r\n", "\n").replace('\r', '\n');
    StringBuilder out = new StringBuilder(normalized.length());
    for (int i = 0; i < normalized.length(); i++) {
      char c = normalized.charAt(i);
      if (c == '\n' || (c >= 0x20 && c != 0x7F)) {
        out.append(c);
      }
    }
    return out.toString().trim();
  }

  private static String sanitizePaypalUrl(String paypalUrl) {
    if (paypalUrl == null || paypalUrl.isEmpty()) {
      return "";
    }
    for (int i = 0; i < paypalUrl.length(); i++) {
      char c = paypalUrl.charAt(i);
      if (c <= 0x1F || c == 0x7F || Character.isWhitespace(c) || c == '\\') {
        return "";
      }
    }
    URI uri;
    try {
      uri = new URI(paypalUrl);
    } catch (URISyntaxException e) {
      return "";
    }
    String scheme = uri.getScheme();
    String host = uri.getHost();
    String rawPath = uri.getRawPath();
    if (scheme == null || !"https".equalsIgnoreCase(scheme)) {
      return "";
    }
    if (host == null || !ALLOWED_PAYPAL_HOSTS.contains(host.toLowerCase(Locale.ROOT))) {
      return "";
    }
    if (uri.getUserInfo() != null || uri.getPort() != -1) {
      return "";
    }
    if (rawPath == null || rawPath.length() <= 1 || !rawPath.startsWith("/")) {
      return "";
    }
    return paypalUrl;
  }
}
