package bar.app.billing;

import java.net.URI;
import java.net.URISyntaxException;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.Collection;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Pattern;

/** Pure integer-cent formatting, URL building, and sanitization helpers. */
public final class MoneyUtils {

  private static final Set<String> ALLOWED_PAYPAL_HOSTS = Set.of("paypal.me", "www.paypal.me");
  private static final Pattern EMAIL_LOCAL_PATTERN =
      Pattern.compile("^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+$");
  private static final Pattern EMAIL_LABEL_PATTERN =
      Pattern.compile("^[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$");
  private static final Pattern EMAIL_TLD_PATTERN = Pattern.compile("^[A-Za-z]{2,63}$");
  private static final int MAX_EMAIL_LENGTH = 254;
  private static final int MAX_EMAIL_LOCAL_LENGTH = 64;

  private MoneyUtils() {}

  public static String formatEur(int cents) {
    return formatEur((long) cents);
  }

  public static String formatEur(long cents) {
    String sign = cents < 0 ? "-" : "";
    // Divide before taking abs so Long.MIN_VALUE never overflows.
    long euros = Math.abs(cents / 100L);
    int remainder = (int) Math.abs(cents % 100L);
    return String.format(Locale.ROOT, "%s%d,%02d €", sign, euros, remainder);
  }

  public static int safeSumCents(Collection<Integer> values) {
    if (values == null) {
      throw new IllegalArgumentException("values must not be null");
    }
    int total = 0;
    for (Integer value : values) {
      if (value == null) {
        throw new IllegalArgumentException("cent value must not be null");
      }
      total = Math.addExact(total, value);
    }
    return total;
  }

  public static boolean isValidPaypalTemplate(String template) {
    if (template == null || template.trim().isEmpty()) {
      return false;
    }
    return !buildPaypalUrl(template, 100, "BAR-2026-0001").isEmpty();
  }

  public static String buildPaypalUrl(String template, int amountCents, String invoiceNumber) {
    if (template == null || amountCents <= 0) {
      return "";
    }
    if (containsControlChar(template)) {
      return "";
    }
    String trimmed = template.trim();
    if (trimmed.isEmpty() || containsWhitespaceOrBackslash(trimmed)) {
      return "";
    }

    String lower = trimmed.toLowerCase(Locale.ROOT);
    if (!lower.startsWith("https://paypal.me/") && !lower.startsWith("https://www.paypal.me/")) {
      return "";
    }

    String amountStr = formatPaypalAmount(amountCents);
    boolean hasAmountPlaceholder = trimmed.contains("{amount}");
    String candidate = trimmed;

    if (hasAmountPlaceholder) {
      candidate = candidate.replace("{amount}", amountStr);
    }
    if (candidate.contains("{invoice}") || candidate.contains("{note}")) {
      String encodedNote = URLEncoder.encode(sanitizeHeader(invoiceNumber), StandardCharsets.UTF_8);
      candidate = candidate.replace("{invoice}", encodedNote).replace("{note}", encodedNote);
    }
    if (candidate.indexOf('{') >= 0 || candidate.indexOf('}') >= 0) {
      return "";
    }

    if (!hasAmountPlaceholder) {
      if (candidate.indexOf('?') >= 0 || candidate.indexOf('#') >= 0) {
        return "";
      }
      while (candidate.endsWith("/")) {
        candidate = candidate.substring(0, candidate.length() - 1);
      }
      if (candidate.equalsIgnoreCase("https://paypal.me")
          || candidate.equalsIgnoreCase("https://www.paypal.me")) {
        return "";
      }
      candidate = candidate + "/" + amountStr + "EUR";
    }

    URI uri;
    try {
      uri = new URI(candidate);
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
    if (rawPath == null
        || rawPath.length() <= 1
        || !rawPath.startsWith("/")
        || rawPath.contains("//")
        || hasDotSegment(rawPath)) {
      return "";
    }
    return candidate;
  }

  public static String escapeHtml(String input) {
    if (input == null) {
      return "";
    }
    StringBuilder out = new StringBuilder(input.length() + 16);
    for (int i = 0; i < input.length(); i++) {
      char c = input.charAt(i);
      switch (c) {
        case '&' -> out.append("&amp;");
        case '<' -> out.append("&lt;");
        case '>' -> out.append("&gt;");
        case '"' -> out.append("&quot;");
        case '\'' -> out.append("&#39;");
        default -> out.append(c);
      }
    }
    return out.toString();
  }

  public static String sanitizeHeader(String input) {
    if (input == null) {
      return "";
    }
    StringBuilder out = new StringBuilder(input.length());
    for (int i = 0; i < input.length(); i++) {
      char c = input.charAt(i);
      if (c >= 0x20 && c != 0x7F) {
        out.append(c);
      }
    }
    return out.toString().trim();
  }

  public static boolean isValidEmail(String email) {
    if (email == null || email.isEmpty() || email.length() > MAX_EMAIL_LENGTH) {
      return false;
    }
    for (int i = 0; i < email.length(); i++) {
      char c = email.charAt(i);
      if (c <= 0x20 || c == 0x7F) {
        return false;
      }
    }
    int atIdx = email.indexOf('@');
    if (atIdx <= 0 || atIdx != email.lastIndexOf('@') || atIdx == email.length() - 1) {
      return false;
    }
    String local = email.substring(0, atIdx);
    String domain = email.substring(atIdx + 1);
    if (local.length() > MAX_EMAIL_LOCAL_LENGTH
        || local.startsWith(".")
        || local.endsWith(".")
        || local.contains("..")
        || !EMAIL_LOCAL_PATTERN.matcher(local).matches()) {
      return false;
    }
    if (domain.startsWith(".") || domain.endsWith(".") || domain.contains("..")) {
      return false;
    }
    String[] labels = domain.split("\\.", -1);
    if (labels.length < 2) {
      return false;
    }
    for (int i = 0; i < labels.length; i++) {
      String label = labels[i];
      if (!EMAIL_LABEL_PATTERN.matcher(label).matches()) {
        return false;
      }
      if (i == labels.length - 1 && !EMAIL_TLD_PATTERN.matcher(label).matches()) {
        return false;
      }
    }
    return true;
  }

  private static String formatPaypalAmount(int amountCents) {
    return String.format(Locale.ROOT, "%d.%02d", amountCents / 100, amountCents % 100);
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

  private static boolean containsWhitespaceOrBackslash(String s) {
    for (int i = 0; i < s.length(); i++) {
      char c = s.charAt(i);
      if (Character.isWhitespace(c) || c == '\\') {
        return true;
      }
    }
    return false;
  }

  private static boolean hasDotSegment(String rawPath) {
    String[] segments = rawPath.split("/");
    for (String seg : segments) {
      if (".".equals(seg) || "..".equals(seg)) {
        return true;
      }
    }
    return false;
  }
}
