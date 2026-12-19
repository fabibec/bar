package bar.app.billing;

import bar.app.settings.BarSettings;
import java.time.format.DateTimeFormatter;
import java.util.List;

/** Renders German Apple-style HTML and plain-text invoice emails with strict escaping. */
public final class InvoiceEmailRenderer {

  private static final DateTimeFormatter DE_DATE = DateTimeFormatter.ofPattern("dd.MM.yyyy");

  private InvoiceEmailRenderer() {}

  public record RenderedEmail(String subject, String htmlBody, String textBody) {}

  public static RenderedEmail render(
      InvoiceDetailDTO invoice, BarSettings settings, String paypalUrl) {
    String barName = sanitizeNonNull(settings.barName, "Die Bar");
    String intro =
        stripNullBytes(
            settings.emailIntro == null
                ? "Hier ist deine aktuelle Getränkeabrechnung."
                : settings.emailIntro.trim());
    String invoiceNumber = MoneyUtils.sanitizeHeader(invoice.invoiceNumber());
    String recipientName = MoneyUtils.sanitizeHeader(invoice.userDisplayName());
    String dueDateText = invoice.dueDate() == null ? "" : DE_DATE.format(invoice.dueDate());
    String totalText = MoneyUtils.formatEur(invoice.totalCents());
    String paidText = MoneyUtils.formatEur(invoice.paidCents());
    String remainingText = MoneyUtils.formatEur(invoice.remainingCents());
    String iban = MoneyUtils.sanitizeHeader(settings.iban);
    String accountHolder = MoneyUtils.sanitizeHeader(settings.accountHolder);
    String safePaypalUrl = invoice.remainingCents() > 0 && paypalUrl != null ? paypalUrl : "";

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
            invoice.lineItems(),
            totalText,
            invoice.paidCents() > 0 ? paidText : null,
            remainingText,
            stripNullBytes(invoice.note() == null ? "" : invoice.note().trim()),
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
            invoice.lineItems(),
            totalText,
            invoice.paidCents() > 0 ? paidText : null,
            remainingText,
            stripNullBytes(invoice.note() == null ? "" : invoice.note().trim()),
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
      List<InvoiceLineItemDTO> lineItems,
      String totalText,
      String paidText,
      String remainingText,
      String note,
      String paypalUrl,
      String iban,
      String accountHolder) {
    StringBuilder rows = new StringBuilder();
    for (InvoiceLineItemDTO item : lineItems) {
      rows.append("<tr>")
          .append(
              "<td style=\"padding:12px 0;border-bottom:1px solid #f2f2f7;"
                  + "font-size:15px;color:#1d1d1f;\">")
          .append(MoneyUtils.escapeHtml(item.label()))
          .append("</td>")
          .append(
              "<td style=\"padding:12px 8px;border-bottom:1px solid #f2f2f7;"
                  + "font-size:15px;color:#6e6e73;text-align:right;white-space:nowrap;\">")
          .append(item.quantity())
          .append(" &times; ")
          .append(MoneyUtils.escapeHtml(MoneyUtils.formatEur(item.unitPriceCents())))
          .append("</td>")
          .append(
              "<td style=\"padding:12px 0;border-bottom:1px solid #f2f2f7;"
                  + "font-size:15px;font-weight:600;color:#1d1d1f;text-align:right;"
                  + "white-space:nowrap;\">")
          .append(MoneyUtils.escapeHtml(MoneyUtils.formatEur(item.totalCents())))
          .append("</td>")
          .append("</tr>");
    }

    StringBuilder html = new StringBuilder(2048);
    html.append("<!DOCTYPE html>")
        .append("<html lang=\"de\"><head><meta charset=\"UTF-8\">")
        .append("<meta name=\"viewport\" content=\"width=device-width,initial-scale=1.0\">")
        .append("<title>")
        .append(MoneyUtils.escapeHtml(barName))
        .append(" – Rechnung ")
        .append(MoneyUtils.escapeHtml(invoiceNumber))
        .append("</title></head>")
        .append(
            "<body style=\"margin:0;padding:32px 16px;background-color:#f5f5f7;"
                + "font-family:-apple-system,BlinkMacSystemFont,'SF Pro Text','Helvetica Neue',"
                + "Arial,sans-serif;color:#1d1d1f;\">")
        .append(
            "<table role=\"presentation\" width=\"100%\" cellspacing=\"0\" cellpadding=\"0\""
                + " style=\"max-width:560px;margin:0 auto;\"><tr><td>")
        .append(
            "<div style=\"background-color:#ffffff;border-radius:18px;padding:32px 28px;"
                + "border:1px solid #e5e5ea;\">")
        .append(
            "<div style=\"font-size:13px;font-weight:600;letter-spacing:0.04em;"
                + "text-transform:uppercase;color:#007aff;margin-bottom:8px;\">")
        .append(MoneyUtils.escapeHtml(barName))
        .append("</div>")
        .append("<h1 style=\"margin:0 0 8px 0;font-size:24px;font-weight:700;color:#1d1d1f;\">")
        .append("Rechnung ")
        .append(MoneyUtils.escapeHtml(invoiceNumber))
        .append("</h1>")
        .append("<p style=\"margin:0 0 20px 0;font-size:15px;line-height:1.5;color:#6e6e73;\">")
        .append("Hallo ")
        .append(MoneyUtils.escapeHtml(recipientName))
        .append(",<br>")
        .append(MoneyUtils.escapeHtml(intro).replace("\n", "<br>"))
        .append("</p>")
        .append(
            "<div style=\"background-color:#f5f5f7;border-radius:12px;padding:16px 20px;"
                + "margin-bottom:24px;\">")
        .append(
            "<div style=\"font-size:13px;color:#6e6e73;margin-bottom:4px;\">Offener Betrag</div>")
        .append("<div style=\"font-size:28px;font-weight:700;color:#1d1d1f;\">")
        .append(MoneyUtils.escapeHtml(remainingText))
        .append("</div>");
    if (!dueDateText.isEmpty()) {
      html.append("<div style=\"font-size:13px;color:#6e6e73;margin-top:4px;\">Fällig bis ")
          .append(MoneyUtils.escapeHtml(dueDateText))
          .append("</div>");
    }
    html.append("</div>");

    if (!rows.isEmpty()) {
      html.append("<table width=\"100%\" cellspacing=\"0\" cellpadding=\"0\"")
          .append(" style=\"border-collapse:collapse;margin-bottom:16px;\">")
          .append(rows)
          .append("</table>");
    }

    html.append(
            "<table width=\"100%\" cellspacing=\"0\" cellpadding=\"0\" style=\"margin-bottom:24px;\">")
        .append("<tr><td style=\"padding:6px 0;font-size:15px;color:#6e6e73;\">Gesamt</td>")
        .append("<td style=\"padding:6px 0;font-size:15px;color:#1d1d1f;text-align:right;\">")
        .append(MoneyUtils.escapeHtml(totalText))
        .append("</td></tr>");
    if (paidText != null) {
      html.append(
              "<tr><td style=\"padding:4px 0;font-size:14px;color:#34c759;\">Bereits bezahlt</td>")
          .append("<td style=\"padding:4px 0;font-size:14px;color:#34c759;text-align:right;\">")
          .append(MoneyUtils.escapeHtml(paidText))
          .append("</td></tr>");
    }
    html.append(
            "<tr><td style=\"padding:10px 0 0 0;border-top:1px solid #d2d2d7;font-size:16px;"
                + "font-weight:700;color:#1d1d1f;\">Zu zahlen</td>")
        .append(
            "<td style=\"padding:10px 0 0 0;border-top:1px solid #d2d2d7;font-size:16px;"
                + "font-weight:700;color:#1d1d1f;text-align:right;\">")
        .append(MoneyUtils.escapeHtml(remainingText))
        .append("</td></tr></table>");

    if (!note.isEmpty()) {
      html.append(
              "<p style=\"margin:0 0 20px 0;padding:12px 14px;background-color:#f5f5f7;"
                  + "border-radius:10px;font-size:14px;color:#3a3a3c;\">")
          .append(MoneyUtils.escapeHtml(note).replace("\n", "<br>"))
          .append("</p>");
    }

    if (!paypalUrl.isEmpty()) {
      String escapedUrl = MoneyUtils.escapeHtml(paypalUrl);
      html.append("<div style=\"text-align:center;margin:24px 0;\">")
          .append("<a href=\"")
          .append(escapedUrl)
          .append(
              "\" style=\"display:inline-block;background-color:#007aff;color:#ffffff;"
                  + "text-decoration:none;font-size:15px;font-weight:600;padding:13px 28px;"
                  + "border-radius:999px;\">Mit PayPal bezahlen</a>")
          .append("<div style=\"margin-top:8px;font-size:12px;color:#8e8e93;\">")
          .append(escapedUrl)
          .append("</div></div>");
    }

    if (!iban.isEmpty() || !accountHolder.isEmpty()) {
      html.append(
              "<div style=\"margin-top:20px;padding:16px 18px;border:1px solid #e5e5ea;"
                  + "border-radius:12px;\">")
          .append(
              "<div style=\"font-size:13px;font-weight:600;color:#1d1d1f;margin-bottom:6px;\">"
                  + "Überweisung</div>");
      if (!accountHolder.isEmpty()) {
        html.append("<div style=\"font-size:14px;color:#3a3a3c;\">Empfänger: ")
            .append(MoneyUtils.escapeHtml(accountHolder))
            .append("</div>");
      }
      if (!iban.isEmpty()) {
        html.append("<div style=\"font-size:14px;color:#3a3a3c;\">IBAN: ")
            .append(MoneyUtils.escapeHtml(iban))
            .append("</div>");
      }
      html.append("<div style=\"font-size:14px;color:#3a3a3c;\">Verwendungszweck: ")
          .append(MoneyUtils.escapeHtml(invoiceNumber))
          .append("</div></div>");
    }

    html.append("</div>")
        .append("<p style=\"margin:16px 0 0 0;text-align:center;font-size:12px;color:#8e8e93;\">")
        .append("Automatisch erstellt von ")
        .append(MoneyUtils.escapeHtml(barName))
        .append("</p></td></tr></table></body></html>");

    return html.toString();
  }

  private static String buildText(
      String barName,
      String recipientName,
      String intro,
      String invoiceNumber,
      String dueDateText,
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
    text.append(intro).append("\n\n");

    if (!lineItems.isEmpty()) {
      text.append("Positionen:\n");
      for (InvoiceLineItemDTO item : lineItems) {
        text.append("- ")
            .append(item.label())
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
    if (!dueDateText.isEmpty()) {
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

  private static String stripNullBytes(String value) {
    return value.replace("\0", "");
  }
}
