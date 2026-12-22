package bar.app.security;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;

import bar.app.common.AppException;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.function.Function;
import net.jqwik.api.Arbitraries;
import net.jqwik.api.Arbitrary;
import net.jqwik.api.ForAll;
import net.jqwik.api.Property;
import net.jqwik.api.Provide;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

class PasskeysTest {

  private static final ObjectMapper MAPPER = new ObjectMapper();

  private static JsonNode json(String raw) {
    return MAPPER.readTree(raw);
  }

  @Test
  void rpDomainIsTheLowercasedHostOfThePublicUrl() {
    assertEquals(
        Optional.of("bar.f-becker.dev"),
        Passkeys.rpDomain(Optional.of("https://Bar.F-Becker.dev/")));
    assertEquals(
        Optional.of("bar.example.test"),
        Passkeys.rpDomain(Optional.of(" https://bar.example.test:8443 ")));
    assertEquals(Optional.of("localhost"), Passkeys.rpDomain(Optional.of("http://localhost:8080")));
  }

  @Test
  void rpDomainIsEmptyForMissingOrUnusableUrls() {
    assertEquals(Optional.empty(), Passkeys.rpDomain(Optional.empty()));
    assertEquals(Optional.empty(), Passkeys.rpDomain(null));
    assertEquals(Optional.empty(), Passkeys.rpDomain(Optional.of("  ")));
    assertEquals(Optional.empty(), Passkeys.rpDomain(Optional.of("not a url")));
    assertEquals(Optional.empty(), Passkeys.rpDomain(Optional.of("http://192.168.1.10")));
    assertEquals(Optional.empty(), Passkeys.rpDomain(Optional.of("http://[::1]:8080")));
    assertEquals(Optional.empty(), Passkeys.rpDomain(Optional.of("ftp://bar.example.test")));
    assertEquals(Optional.empty(), Passkeys.rpDomain(Optional.of("http://bar.example.test")));
  }

  @Test
  void parseAssertionKeepsOnlyKnownFields() {
    Map<String, Object> parsed =
        Passkeys.parseAssertion(
            json(
                """
                {"type":"public-key","id":"YWJj","rawId":"YWJj","extra":1,
                 "response":{"authenticatorData":"YQ","clientDataJSON":"Yg","signature":"Yw",
                             "userHandle":null,"x":"y"}}
                """));
    assertEquals(
        Map.of("authenticatorData", "YQ", "clientDataJSON", "Yg", "signature", "Yw"),
        parsed.get("response"));
    assertFalse(parsed.containsKey("extra"));
    assertEquals("YWJj", parsed.get("rawId"));
  }

  @Test
  void parseRegistrationRequiresAttestation() {
    assertThrows(
        AppException.class,
        () ->
            Passkeys.parseRegistrationCredential(
                json(
                    "{\"type\":\"public-key\",\"id\":\"YWJj\",\"rawId\":\"YWJj\",\"response\":{\"clientDataJSON\":\"Yg\"}}")));
  }

  @Test
  void parseRejectsPaddedOrStandardBase64() {
    assertThrows(
        AppException.class,
        () ->
            Passkeys.parseAssertion(
                json(
                    "{\"type\":\"public-key\",\"id\":\"YW+j\",\"rawId\":\"YW+j\",\"response\":{\"authenticatorData\":\"YQ\",\"clientDataJSON\":\"Yg\",\"signature\":\"Yw==\"}}")));
  }

  @Test
  void sanitizeNameTrimsDefaultsAndRejectsBadInput() {
    assertEquals("iPhone", Passkeys.sanitizeName("  iPhone "));
    assertEquals("Passkey", Passkeys.sanitizeName(null));
    assertEquals("Passkey", Passkeys.sanitizeName("   "));
    assertThrows(AppException.class, () -> Passkeys.sanitizeName("a\nb"));
    assertThrows(AppException.class, () -> Passkeys.sanitizeName("x".repeat(61)));
  }

  @Provide
  Arbitrary<String> jsonish() {
    Arbitrary<String> fragments =
        Arbitraries.of(
            "{",
            "}",
            "[",
            "]",
            ",",
            ":",
            "\"type\"",
            "\"public-key\"",
            "\"id\"",
            "\"rawId\"",
            "\"response\"",
            "\"signature\"",
            "\"YWJj\"",
            "null",
            "1",
            "true",
            "\"\"");
    return fragments.list().ofMaxSize(40).map(parts -> String.join("", parts));
  }

  @Property(tries = 500)
  void parsersOnlyEverFailWithInvalidCredential(@ForAll("jsonish") String raw) {
    JsonNode node;
    try {
      node = MAPPER.readTree(raw);
    } catch (RuntimeException notJson) {
      return;
    }
    List<Function<JsonNode, Map<String, Object>>> parsers =
        List.of(Passkeys::parseAssertion, Passkeys::parseRegistrationCredential);
    for (Function<JsonNode, Map<String, Object>> parser : parsers) {
      try {
        parser.apply(node);
      } catch (AppException e) {
        assertEquals("invalid_credential", e.code());
      }
    }
  }
}
