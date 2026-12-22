package bar.app.security;

import bar.app.common.AppException;
import java.net.URI;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.regex.Pattern;
import tools.jackson.databind.JsonNode;

/**
 * Boundary helpers for passkeys (WebAuthn): relying-party domain derivation and strict parsing of
 * browser credentials into whitelisted maps before they are forwarded to Zitadel.
 */
public final class Passkeys {

  static final String DEFAULT_NAME = "Passkey";
  static final int MAX_NAME_LENGTH = 60;

  private static final Pattern BASE64URL = Pattern.compile("^[A-Za-z0-9_-]+$");
  private static final Pattern HOSTNAME =
      Pattern.compile(
          "^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)(\\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)*$");
  private static final Pattern IPV4 = Pattern.compile("^[0-9.]+$");

  // Credential IDs are at most 1023 bytes; the other limits leave generous room above what real
  // platform authenticators produce while bounding what we parse and forward.
  private static final int MAX_ID_CHARS = 1_400;
  private static final int MAX_CLIENT_DATA_CHARS = 8_192;
  private static final int MAX_AUTHENTICATOR_DATA_CHARS = 8_192;
  private static final int MAX_SIGNATURE_CHARS = 2_048;
  private static final int MAX_USER_HANDLE_CHARS = 128;
  private static final int MAX_ATTESTATION_CHARS = 65_536;

  private Passkeys() {}

  /**
   * WebAuthn binds credentials to a registrable domain, so the relying-party ID is the host of the
   * configured public URL. Empty when no usable URL is set: IP literals are not valid RP IDs and
   * browsers only offer WebAuthn on HTTPS (or plain HTTP on localhost).
   */
  public static Optional<String> rpDomain(Optional<String> publicUrl) {
    if (publicUrl == null || publicUrl.isEmpty() || publicUrl.get().isBlank()) {
      return Optional.empty();
    }
    final URI uri;
    try {
      uri = URI.create(publicUrl.get().trim());
    } catch (IllegalArgumentException e) {
      return Optional.empty();
    }
    String scheme = uri.getScheme() == null ? "" : uri.getScheme().toLowerCase(Locale.ROOT);
    String host = uri.getHost() == null ? "" : uri.getHost().toLowerCase(Locale.ROOT);
    if (host.isEmpty() || IPV4.matcher(host).matches() || !HOSTNAME.matcher(host).matches()) {
      return Optional.empty();
    }
    boolean secureContext =
        "https".equals(scheme) || ("http".equals(scheme) && "localhost".equals(host));
    return secureContext ? Optional.of(host) : Optional.empty();
  }

  /** Parses the result of {@code navigator.credentials.get()} (an authentication assertion). */
  static Map<String, Object> parseAssertion(JsonNode credential) {
    JsonNode response = requireCredentialEnvelope(credential);
    Map<String, Object> parsedResponse = new LinkedHashMap<>();
    parsedResponse.put(
        "authenticatorData",
        requireBase64Url(response, "authenticatorData", MAX_AUTHENTICATOR_DATA_CHARS));
    parsedResponse.put(
        "clientDataJSON", requireBase64Url(response, "clientDataJSON", MAX_CLIENT_DATA_CHARS));
    parsedResponse.put("signature", requireBase64Url(response, "signature", MAX_SIGNATURE_CHARS));
    JsonNode userHandle = response.get("userHandle");
    if (userHandle != null && !userHandle.isNull()) {
      parsedResponse.put(
          "userHandle", requireBase64Url(response, "userHandle", MAX_USER_HANDLE_CHARS));
    }
    return envelope(credential, parsedResponse);
  }

  /** Parses the result of {@code navigator.credentials.create()} (a new credential). */
  static Map<String, Object> parseRegistrationCredential(JsonNode credential) {
    JsonNode response = requireCredentialEnvelope(credential);
    Map<String, Object> parsedResponse = new LinkedHashMap<>();
    parsedResponse.put(
        "attestationObject",
        requireBase64Url(response, "attestationObject", MAX_ATTESTATION_CHARS));
    parsedResponse.put(
        "clientDataJSON", requireBase64Url(response, "clientDataJSON", MAX_CLIENT_DATA_CHARS));
    return envelope(credential, parsedResponse);
  }

  /** Trims a user-chosen passkey label; blank means the default label. */
  static String sanitizeName(String raw) {
    if (raw == null || raw.isBlank()) {
      return DEFAULT_NAME;
    }
    String trimmed = raw.trim();
    if (trimmed.length() > MAX_NAME_LENGTH || trimmed.chars().anyMatch(Character::isISOControl)) {
      throw AppException.badRequest(
          "invalid_passkey_name",
          "Name darf höchstens " + MAX_NAME_LENGTH + " Zeichen ohne Steuerzeichen haben");
    }
    return trimmed;
  }

  private static JsonNode requireCredentialEnvelope(JsonNode credential) {
    if (credential == null || !credential.isObject()) {
      throw invalid();
    }
    JsonNode type = credential.get("type");
    if (type == null || !type.isString() || !"public-key".equals(type.asString())) {
      throw invalid();
    }
    String id = requireBase64Url(credential, "id", MAX_ID_CHARS);
    String rawId = requireBase64Url(credential, "rawId", MAX_ID_CHARS);
    if (!id.equals(rawId)) {
      throw invalid();
    }
    JsonNode response = credential.get("response");
    if (response == null || !response.isObject()) {
      throw invalid();
    }
    return response;
  }

  private static Map<String, Object> envelope(JsonNode credential, Map<String, Object> response) {
    Map<String, Object> parsed = new LinkedHashMap<>();
    parsed.put("type", "public-key");
    parsed.put("id", credential.get("id").asString());
    parsed.put("rawId", credential.get("rawId").asString());
    parsed.put("response", response);
    return parsed;
  }

  private static String requireBase64Url(JsonNode parent, String field, int maxChars) {
    JsonNode node = parent.get(field);
    if (node == null || !node.isString()) {
      throw invalid();
    }
    String value = node.asString();
    if (value.isEmpty() || value.length() > maxChars || !BASE64URL.matcher(value).matches()) {
      throw invalid();
    }
    return value;
  }

  private static AppException invalid() {
    return AppException.badRequest("invalid_credential", "Ungültige Passkey-Antwort");
  }
}
