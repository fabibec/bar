package bar.app.security;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.hasSize;
import static org.hamcrest.Matchers.not;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import bar.app.security.ZitadelSessionAuthTest.MockZitadelServerResource;
import bar.app.security.ZitadelSessionAuthTest.MockZitadelServerResource.MockUser;
import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.TestProfile;
import io.restassured.http.ContentType;
import io.restassured.response.Response;
import io.restassured.specification.RequestSpecification;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
import jakarta.transaction.Transactional;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.logging.Handler;
import java.util.logging.Level;
import java.util.logging.LogRecord;
import java.util.logging.Logger;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

/** Passkey (WebAuthn) registration, management and login against the mock Zitadel server. */
@QuarkusTest
@TestProfile(ZitadelSessionAuthTest.ZitadelModeProfile.class)
class PasskeyAuthTest {

  private static final String USER_ID = "zit-pk-user-01";
  private static final String USERNAME = "paula";
  private static final String EMAIL = "paula.pass@example.test";
  private static final String PASSWORD = "PaulaPass!123";
  private static final String CREDENTIAL_ID = "Y3JlZC0x";
  private static final String LOGIN_START = "/api/auth/passkey/login/start";
  private static final String LOGIN_FINISH = "/api/auth/passkey/login/finish";
  private static final String PASSKEYS = "/api/auth/passkeys";

  @Inject EntityManager em;
  @Inject ObjectMapper objectMapper;
  @Inject ZitadelSessionService sessionService;

  private final List<String> logs = Collections.synchronizedList(new ArrayList<>());
  private final Handler logHandler =
      new Handler() {
        @Override
        public void publish(LogRecord record) {
          if (record != null && record.getMessage() != null) {
            logs.add(record.getMessage());
          }
        }

        @Override
        public void flush() {}

        @Override
        public void close() {}
      };

  @BeforeEach
  void reset() {
    MockZitadelServerResource.reset();
    sessionService.clearRateLimiterAndCacheForTest();
    MockZitadelServerResource.seedUser(
        new MockUser(
            USER_ID, USERNAME, EMAIL, PASSWORD, "Paula", "Pass", "Paula Pass", null, null));
    Logger logger = Logger.getLogger("bar.app");
    logger.setLevel(Level.ALL);
    logger.addHandler(logHandler);
  }

  @AfterEach
  @Transactional
  void cleanup() {
    Logger.getLogger("bar.app").removeHandler(logHandler);
    em.createNativeStatement(
            "DELETE FROM app_user_role WHERE user_id IN (SELECT id FROM app_user WHERE oidc_sub LIKE 'zit-%')")
        .execute();
    em.createNativeStatement("DELETE FROM app_user WHERE oidc_sub LIKE 'zit-%'").execute();
  }

  private static RequestSpecification csrf() {
    return given()
        .header(
            ZitadelSessionHttpAuthenticationMechanism.CSRF_HEADER_NAME,
            ZitadelSessionHttpAuthenticationMechanism.CSRF_HEADER_VALUE)
        .contentType(ContentType.JSON);
  }

  private String passwordLogin() {
    return csrf()
        .body(Map.of("identifier", USERNAME, "password", PASSWORD))
        .post("/api/auth/login")
        .then()
        .statusCode(200)
        .extract()
        .cookie(ZitadelSessionService.SESSION_COOKIE_NAME);
  }

  private static Map<String, Object> registrationCredential() {
    Map<String, Object> credential = new HashMap<>();
    credential.put("type", "public-key");
    credential.put("id", CREDENTIAL_ID);
    credential.put("rawId", CREDENTIAL_ID);
    credential.put("authenticatorAttachment", "platform");
    credential.put("response", Map.of("attestationObject", "YXR0ZXN0", "clientDataJSON", "Y2Rq"));
    return credential;
  }

  private static Map<String, Object> assertion(String signature) {
    Map<String, Object> response = new HashMap<>();
    response.put("authenticatorData", "YXV0aA");
    response.put("clientDataJSON", "Y2Rq");
    response.put("signature", signature);
    response.put("userHandle", "dXNlcg");
    response.put("injected", "should-be-dropped");
    Map<String, Object> credential = new HashMap<>();
    credential.put("type", "public-key");
    credential.put("id", CREDENTIAL_ID);
    credential.put("rawId", CREDENTIAL_ID);
    credential.put("response", response);
    credential.put("evil", Map.of("nested", "should-be-dropped"));
    return credential;
  }

  private String startPasskeyLogin(String identifier) {
    Response start =
        csrf()
            .body(Map.of("identifier", identifier))
            .post(LOGIN_START)
            .then()
            .statusCode(200)
            .body("publicKey.challenge", equalTo("bG9naW4tY2hhbA"))
            .body("publicKey.rpId", equalTo(MockZitadelServerResource.PASSKEY_DOMAIN))
            .body("publicKey.allowCredentials[0].id", equalTo(CREDENTIAL_ID))
            .extract()
            .response();
    String pending = start.getCookie(ZitadelSessionService.PASSKEY_COOKIE_NAME);
    assertNotNull(pending);
    String setCookie = start.getHeader("Set-Cookie");
    assertTrue(setCookie.contains("HttpOnly"), "pending passkey cookie must be HttpOnly");
    assertTrue(setCookie.contains("Path=/api/auth/passkey/login"), setCookie);
    assertTrue(setCookie.contains("SameSite=Strict"), setCookie);
    assertFalse(start.asString().contains(pending.substring(pending.indexOf('.') + 1)));
    return pending;
  }

  @Test
  void configAdvertisesPasskeyLoginWhenPublicUrlIsSet() {
    given().get("/api/config").then().statusCode(200).body("passkeyLoginEnabled", equalTo(true));
  }

  @Test
  void registerListLoginAndRemovePasskeyEndToEnd() throws Exception {
    String session = passwordLogin();

    Response start =
        csrf()
            .cookie(ZitadelSessionService.SESSION_COOKIE_NAME, session)
            .post(PASSKEYS + "/register/start")
            .then()
            .statusCode(200)
            .body("publicKey.rp.id", equalTo(MockZitadelServerResource.PASSKEY_DOMAIN))
            .body("publicKey.challenge", equalTo("cmVnLWNoYWw"))
            .extract()
            .response();
    String passkeyId = start.path("passkeyId");
    JsonNode registerBody =
        objectMapper.readTree(MockZitadelServerResource.LAST_PASSKEY_REGISTER.get());
    assertEquals(MockZitadelServerResource.PASSKEY_DOMAIN, registerBody.path("domain").asString());

    csrf()
        .cookie(ZitadelSessionService.SESSION_COOKIE_NAME, session)
        .body(
            Map.of(
                "passkeyId",
                passkeyId,
                "name",
                "  iPhone  ",
                "credential",
                registrationCredential()))
        .post(PASSKEYS + "/register/finish")
        .then()
        .statusCode(204);
    JsonNode verifyBody =
        objectMapper.readTree(MockZitadelServerResource.LAST_PASSKEY_VERIFY.get());
    assertEquals("iPhone", verifyBody.path("passkeyName").asString());
    assertFalse(
        verifyBody.path("publicKeyCredential").has("authenticatorAttachment"),
        "only whitelisted credential fields are forwarded");

    given()
        .cookie(ZitadelSessionService.SESSION_COOKIE_NAME, session)
        .get(PASSKEYS)
        .then()
        .statusCode(200)
        .body("$", hasSize(1))
        .body("[0].id", equalTo(passkeyId))
        .body("[0].name", equalTo("iPhone"));

    // Login with email identifier: resolved to the login name, then WebAuthn challenge.
    String pending = startPasskeyLogin(EMAIL);
    JsonNode createBody =
        objectMapper.readTree(MockZitadelServerResource.LAST_WEBAUTHN_SESSION_CREATE.get());
    assertEquals(USERNAME, createBody.path("checks").path("user").path("loginName").asString());
    assertEquals(
        "USER_VERIFICATION_REQUIREMENT_REQUIRED",
        createBody
            .path("challenges")
            .path("webAuthN")
            .path("userVerificationRequirement")
            .asString());
    assertEquals("300s", createBody.path("lifetime").asString());

    Response finish =
        csrf()
            .cookie(ZitadelSessionService.PASSKEY_COOKIE_NAME, pending)
            .body(Map.of("credential", assertion(MockZitadelServerResource.VALID_SIGNATURE)))
            .post(LOGIN_FINISH)
            .then()
            .statusCode(200)
            .body("email", equalTo(EMAIL))
            .extract()
            .response();
    String passkeySession = finish.getCookie(ZitadelSessionService.SESSION_COOKIE_NAME);
    assertNotNull(passkeySession);
    assertEquals("", finish.getCookie(ZitadelSessionService.PASSKEY_COOKIE_NAME));

    JsonNode patchBody = objectMapper.readTree(MockZitadelServerResource.LAST_SESSION_PATCH.get());
    JsonNode forwarded = patchBody.path("checks").path("webAuthN").path("credentialAssertionData");
    assertFalse(forwarded.has("evil"));
    assertFalse(forwarded.path("response").has("injected"));
    assertEquals("dXNlcg", forwarded.path("response").path("userHandle").asString());
    assertEquals("604800s", patchBody.path("lifetime").asString());

    given()
        .cookie(ZitadelSessionService.SESSION_COOKIE_NAME, passkeySession)
        .get("/api/me")
        .then()
        .statusCode(200)
        .body("email", equalTo(EMAIL));

    // The pending cookie is single-use: replaying it after success fails.
    csrf()
        .cookie(ZitadelSessionService.PASSKEY_COOKIE_NAME, pending)
        .body(Map.of("credential", assertion(MockZitadelServerResource.VALID_SIGNATURE)))
        .post(LOGIN_FINISH)
        .then()
        .statusCode(401)
        .body("error.code", equalTo("passkey_failed"));

    csrf()
        .cookie(ZitadelSessionService.SESSION_COOKIE_NAME, session)
        .delete(PASSKEYS + "/" + passkeyId)
        .then()
        .statusCode(204);
    given()
        .cookie(ZitadelSessionService.SESSION_COOKIE_NAME, session)
        .get(PASSKEYS)
        .then()
        .statusCode(200)
        .body("$", hasSize(0));

    String joined = String.join("\n", logs);
    assertFalse(joined.contains(MockZitadelServerResource.VALID_SIGNATURE));
    assertFalse(joined.contains(pending.substring(pending.indexOf('.') + 1)));
    assertFalse(joined.contains(EMAIL));
  }

  @Test
  void pendingRegistrationsAreNotListed() {
    MockZitadelServerResource.seedReadyPasskey(USER_ID, "pk-ready", CREDENTIAL_ID);
    String session = passwordLogin();
    csrf()
        .cookie(ZitadelSessionService.SESSION_COOKIE_NAME, session)
        .post(PASSKEYS + "/register/start")
        .then()
        .statusCode(200);

    given()
        .cookie(ZitadelSessionService.SESSION_COOKIE_NAME, session)
        .get(PASSKEYS)
        .then()
        .statusCode(200)
        .body("$", hasSize(1))
        .body("[0].id", equalTo("pk-ready"));
  }

  @Test
  void wrongSignatureFailsGenericallyAndClearsPendingCookie() {
    MockZitadelServerResource.seedReadyPasskey(USER_ID, "pk-1", CREDENTIAL_ID);
    String pending = startPasskeyLogin(USERNAME);

    Response failed =
        csrf()
            .cookie(ZitadelSessionService.PASSKEY_COOKIE_NAME, pending)
            .body(Map.of("credential", assertion("d3Jvbmc")))
            .post(LOGIN_FINISH)
            .then()
            .statusCode(401)
            .body("error.code", equalTo("passkey_failed"))
            .extract()
            .response();
    assertNull(failed.getCookie(ZitadelSessionService.SESSION_COOKIE_NAME));
    assertEquals("", failed.getCookie(ZitadelSessionService.PASSKEY_COOKIE_NAME));
    // The pending session has no verified factor, so it can never authenticate requests.
    given()
        .cookie(ZitadelSessionService.SESSION_COOKIE_NAME, pending)
        .get("/api/me")
        .then()
        .statusCode(401);
  }

  @Test
  void inactiveUserIsRejectedAfterPasskeyCheckAndSessionIsTerminated() {
    MockZitadelServerResource.seedReadyPasskey(USER_ID, "pk-1", CREDENTIAL_ID);
    passwordLogin();
    deactivate(USER_ID);
    String pending = startPasskeyLogin(USERNAME);

    csrf()
        .cookie(ZitadelSessionService.PASSKEY_COOKIE_NAME, pending)
        .body(Map.of("credential", assertion(MockZitadelServerResource.VALID_SIGNATURE)))
        .post(LOGIN_FINISH)
        .then()
        .statusCode(403)
        .body("error.code", equalTo("user_inactive"));
    assertFalse(MockZitadelServerResource.hasSession(pending.substring(0, pending.indexOf('.'))));
  }

  private void deactivate(String oidcSub) {
    QuarkusTransaction.requiringNew()
        .run(() ->
            em.createNativeStatement("UPDATE app_user SET active = false WHERE oidc_sub = ?1")
                .setParameter(1, oidcSub)
                .execute());
  }

  @Test
  void unknownUserAndUserWithoutPasskeyGetTheSameHelpfulError() {
    for (String identifier : List.of("nobody", "nobody@example.test", USERNAME)) {
      csrf()
          .body(Map.of("identifier", identifier))
          .post(LOGIN_START)
          .then()
          .statusCode(401)
          .body("error.code", equalTo("passkey_failed"))
          .body("error.message", equalTo(PASSKEY_START_FAILED))
          .body("error.message", not(containsString(identifier)));
    }
  }

  private static final String PASSKEY_START_FAILED =
      "Anmeldung mit Passkey nicht möglich. Noch keinen Passkey eingerichtet? Melde dich mit"
          + " Passwort an und füge ihn unter Konto hinzu.";

  @Test
  void finishWithoutOrWithTamperedPendingCookieIsRejectedWithoutCallingZitadel() {
    Map<String, Object> body =
        Map.of("credential", assertion(MockZitadelServerResource.VALID_SIGNATURE));
    csrf()
        .body(body)
        .post(LOGIN_FINISH)
        .then()
        .statusCode(401)
        .body("error.code", equalTo("passkey_failed"));
    for (String cookie : List.of("garbage", "../etc.passwd", "sess-x.", ".token", "a b.c")) {
      csrf()
          .cookie(ZitadelSessionService.PASSKEY_COOKIE_NAME, cookie)
          .body(body)
          .post(LOGIN_FINISH)
          .then()
          .statusCode(401)
          .body("error.code", equalTo("passkey_failed"));
    }
    assertEquals(0, MockZitadelServerResource.SESSION_PATCH_CALLS.get());
  }

  @Test
  void malformedOrMaliciousAssertionsAreRejectedBeforeReachingZitadel() {
    MockZitadelServerResource.seedReadyPasskey(USER_ID, "pk-1", CREDENTIAL_ID);
    String pending = startPasskeyLogin(USERNAME);

    List<Object> badCredentials = new ArrayList<>();
    badCredentials.add("just-a-string");
    badCredentials.add(List.of(1, 2, 3));
    badCredentials.add(Map.of());
    Map<String, Object> wrongType = assertion("c2ln");
    wrongType.put("type", "password");
    badCredentials.add(wrongType);
    Map<String, Object> notBase64 = assertion("c2ln");
    notBase64.put("id", "<script>alert(1)</script>");
    notBase64.put("rawId", "<script>alert(1)</script>");
    badCredentials.add(notBase64);
    Map<String, Object> idMismatch = assertion("c2ln");
    idMismatch.put("rawId", "b3RoZXI");
    badCredentials.add(idMismatch);
    Map<String, Object> missingSignature = assertion("c2ln");
    missingSignature.put(
        "response", Map.of("authenticatorData", "YXV0aA", "clientDataJSON", "Y2Rq"));
    badCredentials.add(missingSignature);
    Map<String, Object> oversized = assertion("c2ln");
    oversized.put(
        "response",
        Map.of(
            "authenticatorData", "YXV0aA",
            "clientDataJSON", "A".repeat(20_000),
            "signature", "c2ln"));
    badCredentials.add(oversized);
    Map<String, Object> numericField = assertion("c2ln");
    numericField.put(
        "response", Map.of("authenticatorData", 42, "clientDataJSON", "Y2Rq", "signature", "c2ln"));
    badCredentials.add(numericField);

    for (Object credential : badCredentials) {
      Map<String, Object> body = new HashMap<>();
      body.put("credential", credential);
      csrf()
          .cookie(ZitadelSessionService.PASSKEY_COOKIE_NAME, pending)
          .body(body)
          .post(LOGIN_FINISH)
          .then()
          .statusCode(400)
          .body("error.code", equalTo("invalid_credential"));
    }
    csrf()
        .cookie(ZitadelSessionService.PASSKEY_COOKIE_NAME, pending)
        .body(Map.of())
        .post(LOGIN_FINISH)
        .then()
        .statusCode(400)
        .body("error.code", equalTo("invalid_credential"));
    assertEquals(0, MockZitadelServerResource.SESSION_PATCH_CALLS.get());
  }

  @Test
  void loginStartValidatesIdentifierAndIsRateLimited() {
    csrf()
        .body(Map.of())
        .post(LOGIN_START)
        .then()
        .statusCode(400)
        .body("error.code", equalTo("invalid_identifier"));
    csrf()
        .body(Map.of("identifier", "a\u0000b"))
        .post(LOGIN_START)
        .then()
        .statusCode(400)
        .body("error.code", equalTo("invalid_identifier"));
    csrf()
        .body(Map.of("identifier", "x".repeat(300)))
        .post(LOGIN_START)
        .then()
        .statusCode(400)
        .body("error.code", equalTo("invalid_identifier"));

    int lastStatus = 0;
    for (int i = 0; i < ZitadelSessionService.RATE_LIMIT_MAX_ATTEMPTS + 2; i++) {
      lastStatus = csrf().body(Map.of("identifier", "nobody")).post(LOGIN_START).statusCode();
    }
    assertEquals(429, lastStatus);
  }

  @Test
  void passkeyLoginEndpointsRequireCsrfHeader() {
    given()
        .contentType(ContentType.JSON)
        .body(Map.of("identifier", USERNAME))
        .post(LOGIN_START)
        .then()
        .statusCode(403);
  }

  @Test
  void managementRequiresSessionAndCsrfAndValidatesInput() {
    given().get(PASSKEYS).then().statusCode(401);
    csrf().post(PASSKEYS + "/register/start").then().statusCode(401);

    String session = passwordLogin();
    given()
        .contentType(ContentType.JSON)
        .cookie(ZitadelSessionService.SESSION_COOKIE_NAME, session)
        .post(PASSKEYS + "/register/start")
        .then()
        .statusCode(403);

    String passkeyId =
        csrf()
            .cookie(ZitadelSessionService.SESSION_COOKIE_NAME, session)
            .post(PASSKEYS + "/register/start")
            .then()
            .statusCode(200)
            .extract()
            .path("passkeyId");

    List<Map<String, Object>> badBodies = new ArrayList<>();
    badBodies.add(Map.of("passkeyId", "../../users", "credential", registrationCredential()));
    badBodies.add(
        Map.of(
            "passkeyId",
            passkeyId,
            "name",
            "x".repeat(61),
            "credential",
            registrationCredential()));
    badBodies.add(
        Map.of(
            "passkeyId",
            passkeyId,
            "name",
            "bad\u0007name",
            "credential",
            registrationCredential()));
    Map<String, Object> noAttestation = registrationCredential();
    noAttestation.put("response", Map.of("clientDataJSON", "Y2Rq"));
    badBodies.add(Map.of("passkeyId", passkeyId, "credential", noAttestation));
    badBodies.add(Map.of("passkeyId", passkeyId));
    for (Map<String, Object> body : badBodies) {
      csrf()
          .cookie(ZitadelSessionService.SESSION_COOKIE_NAME, session)
          .body(body)
          .post(PASSKEYS + "/register/finish")
          .then()
          .statusCode(400);
    }
    assertNull(MockZitadelServerResource.LAST_PASSKEY_VERIFY.get());

    // Blank name falls back to a default label.
    csrf()
        .cookie(ZitadelSessionService.SESSION_COOKIE_NAME, session)
        .body(Map.of("passkeyId", passkeyId, "name", "   ", "credential", registrationCredential()))
        .post(PASSKEYS + "/register/finish")
        .then()
        .statusCode(204);
    given()
        .cookie(ZitadelSessionService.SESSION_COOKIE_NAME, session)
        .get(PASSKEYS)
        .then()
        .body("[0].name", equalTo("Passkey"));

    csrf()
        .cookie(ZitadelSessionService.SESSION_COOKIE_NAME, session)
        .delete(PASSKEYS + "/not%20safe")
        .then()
        .statusCode(400);
    csrf()
        .cookie(ZitadelSessionService.SESSION_COOKIE_NAME, session)
        .delete(PASSKEYS + "/pk-unknown")
        .then()
        .statusCode(404)
        .body("error.code", equalTo("passkey_not_found"));
  }

  @Test
  void cannotRemoveAnotherUsersPasskey() {
    MockZitadelServerResource.seedUser(
        new MockUser(
            "zit-pk-other",
            "otto",
            "otto@example.test",
            "OttoPass!123",
            "Otto",
            "O",
            "Otto O",
            null,
            null));
    MockZitadelServerResource.seedReadyPasskey("zit-pk-other", "pk-otto", "b3R0bw");
    String session = passwordLogin();

    csrf()
        .cookie(ZitadelSessionService.SESSION_COOKIE_NAME, session)
        .delete(PASSKEYS + "/pk-otto")
        .then()
        .statusCode(404);
    assertTrue(MockZitadelServerResource.PASSKEYS.containsKey("pk-otto"));
  }
}
