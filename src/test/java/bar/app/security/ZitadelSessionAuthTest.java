package bar.app.security;

import static io.restassured.RestAssured.given;
import static org.hamcrest.Matchers.containsString;
import static org.hamcrest.Matchers.equalTo;
import static org.hamcrest.Matchers.hasKey;
import static org.hamcrest.Matchers.not;
import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import bar.app.common.AppConfig;
import bar.app.common.AppException;
import bar.app.user.entity.Role;
import bar.app.user.service.UserService;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import io.quarkus.security.identity.SecurityIdentity;
import io.quarkus.test.common.QuarkusTestResourceLifecycleManager;
import io.quarkus.test.junit.QuarkusTest;
import io.quarkus.test.junit.QuarkusTestProfile;
import io.quarkus.test.junit.TestProfile;
import io.restassured.http.ContentType;
import io.restassured.response.Response;
import io.vertx.core.http.Cookie;
import io.vertx.core.http.HttpMethod;
import io.vertx.core.http.HttpServerRequest;
import io.vertx.core.http.HttpServerResponse;
import io.vertx.ext.web.RoutingContext;
import jakarta.inject.Inject;
import jakarta.persistence.EntityManager;
import jakarta.transaction.Transactional;
import java.io.IOException;
import java.io.OutputStream;
import java.lang.reflect.Proxy;
import java.net.InetSocketAddress;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import java.util.logging.Handler;
import java.util.logging.Level;
import java.util.logging.LogRecord;
import java.util.logging.Logger;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@QuarkusTest
@TestProfile(ZitadelSessionAuthTest.ZitadelModeProfile.class)
class ZitadelSessionAuthTest {

  private static final String SERVICE_TOKEN = "zitadel-pat-ultra-secret-987654321";
  private static final String GOOGLE_IDP_ID = "idp-google-secret-111";
  private static final String ORG_ID = "org-bar-777";
  private static final String PUBLIC_URL = "https://bar.example.test";
  private static final String BOOTSTRAP_ADMIN_EMAIL = "boss-admin@example.test";

  @Inject EntityManager em;
  @Inject ObjectMapper objectMapper;
  @Inject ZitadelSessionService sessionService;
  @Inject UserService userService;

  private CapturingLogHandler logHandler;
  private Logger securityLogger;

  @BeforeEach
  void resetStubAndAttachLogCapture() {
    MockZitadelServerResource.reset();
    sessionService.clearRateLimiterAndCacheForTest();
    logHandler = new CapturingLogHandler();
    securityLogger = Logger.getLogger("bar.app");
    securityLogger.setLevel(Level.ALL);
    securityLogger.addHandler(logHandler);
  }

  @AfterEach
  @Transactional
  void cleanupAfterTest() {
    if (securityLogger != null && logHandler != null) {
      securityLogger.removeHandler(logHandler);
    }
    em.createNativeStatement(
            "DELETE FROM app_user_role WHERE user_id IN (SELECT id FROM app_user WHERE oidc_sub LIKE 'zit-%')")
        .execute();
    em.createNativeStatement("DELETE FROM app_user WHERE oidc_sub LIKE 'zit-%'").execute();
  }

  public static class ZitadelModeProfile implements QuarkusTestProfile {
    @Override
    public List<TestResourceEntry> testResources() {
      return List.of(new TestResourceEntry(MockZitadelServerResource.class));
    }

    @Override
    public Map<String, String> getConfigOverrides() {
      return Map.of(
          "app.auth.mode", "zitadel",
          "app.auth.zitadel-service-token", SERVICE_TOKEN,
          "app.auth.zitadel-org-id", ORG_ID,
          "app.auth.zitadel-google-idp-id", GOOGLE_IDP_ID,
          "app.auth.public-url", PUBLIC_URL,
          "app.auth.bootstrap-admin-email", BOOTSTRAP_ADMIN_EMAIL,
          "app.auth.session-lifetime-seconds", "604800",
          "quarkus.oidc.tenant-enabled", "false");
    }
  }

  public static class MockZitadelServerResource implements QuarkusTestResourceLifecycleManager {
    private static HttpServer server;
    private static final ObjectMapper MAPPER = new ObjectMapper();
    private static final Map<String, MockUser> USERS_BY_ID = new ConcurrentHashMap<>();
    private static final Map<String, MockUser> USERS_BY_EMAIL = new ConcurrentHashMap<>();
    private static final Map<String, MockSession> SESSIONS = new ConcurrentHashMap<>();
    static final AtomicInteger SEARCH_REQUESTS = new AtomicInteger();
    private static final Map<String, MockIdpIntent> IDP_INTENTS = new ConcurrentHashMap<>();
    private static final AtomicInteger VALIDATE_SESSION_CALLS = new AtomicInteger();
    private static final AtomicInteger TERMINATE_SESSION_CALLS = new AtomicInteger();
    private static final AtomicInteger CREATE_USER_CALLS = new AtomicInteger();
    private static final List<String> LAST_CREATED_ORG_IDS = new CopyOnWriteArrayList<>();
    private static final AtomicReference<String> OVERRIDE_AUTH_URL = new AtomicReference<>();
    static final String PASSKEY_DOMAIN = "bar.example.test";
    static final String VALID_SIGNATURE = "c2lnLW9r";
    static final Map<String, MockPasskey> PASSKEYS = new ConcurrentHashMap<>();
    static final java.util.Set<String> WEBAUTHN_VERIFIED = ConcurrentHashMap.newKeySet();
    static final AtomicInteger SESSION_PATCH_CALLS = new AtomicInteger();
    static final AtomicReference<String> LAST_WEBAUTHN_SESSION_CREATE = new AtomicReference<>();
    static final AtomicReference<String> LAST_SESSION_PATCH = new AtomicReference<>();
    static final AtomicReference<String> LAST_PASSKEY_REGISTER = new AtomicReference<>();
    static final AtomicReference<String> LAST_PASSKEY_VERIFY = new AtomicReference<>();

    record MockPasskey(
        String passkeyId, String userId, String name, String credentialId, boolean ready) {}

    record MockUser(
        String userId,
        String username,
        String email,
        String password,
        String givenName,
        String familyName,
        String displayName,
        String idpId,
        String idpUserId) {}

    record MockSession(
        String sessionId,
        String sessionToken,
        String userId,
        String loginName,
        String displayName,
        Instant expiresAt,
        boolean hasVerifiedFactor) {}

    record MockIdpIntent(
        String intentId,
        String intentToken,
        String linkedUserId,
        String idpId,
        String idpUserId,
        String idpUserName,
        String email,
        String givenName,
        String familyName,
        String displayName) {}

    static void reset() {
      USERS_BY_ID.clear();
      USERS_BY_EMAIL.clear();
      SESSIONS.clear();
      SEARCH_REQUESTS.set(0);
      IDP_INTENTS.clear();
      VALIDATE_SESSION_CALLS.set(0);
      TERMINATE_SESSION_CALLS.set(0);
      CREATE_USER_CALLS.set(0);
      LAST_CREATED_ORG_IDS.clear();
      OVERRIDE_AUTH_URL.set(null);
      PASSKEYS.clear();
      WEBAUTHN_VERIFIED.clear();
      SESSION_PATCH_CALLS.set(0);
      LAST_WEBAUTHN_SESSION_CREATE.set(null);
      LAST_SESSION_PATCH.set(null);
      LAST_PASSKEY_REGISTER.set(null);
      LAST_PASSKEY_VERIFY.set(null);
    }

    static void seedReadyPasskey(String userId, String passkeyId, String credentialId) {
      PASSKEYS.put(passkeyId, new MockPasskey(passkeyId, userId, "Seeded", credentialId, true));
    }

    static boolean hasSession(String sessionId) {
      return SESSIONS.containsKey(sessionId);
    }

    static void seedUser(MockUser user) {
      USERS_BY_ID.put(user.userId(), user);
      USERS_BY_EMAIL.put(user.email().toLowerCase(), user);
    }

    static void seedIdpIntent(MockIdpIntent intent) {
      IDP_INTENTS.put(intent.intentId(), intent);
    }

    static int validateSessionCalls() {
      return VALIDATE_SESSION_CALLS.get();
    }

    static int terminateSessionCalls() {
      return TERMINATE_SESSION_CALLS.get();
    }

    static int createUserCalls() {
      return CREATE_USER_CALLS.get();
    }

    @Override
    public Map<String, String> start() {
      try {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/v2/", MockZitadelServerResource::handle);
        server.start();
        String baseUrl = "http://127.0.0.1:" + server.getAddress().getPort();
        return Map.of("app.auth.zitadel-issuer", baseUrl);
      } catch (IOException e) {
        throw new IllegalStateException("Failed to start mock Zitadel server", e);
      }
    }

    @Override
    public void stop() {
      if (server != null) {
        server.stop(0);
        server = null;
      }
    }

    private static void handle(HttpExchange exchange) throws IOException {
      String authHeader = exchange.getRequestHeaders().getFirst("Authorization");
      if (!("Bearer " + SERVICE_TOKEN).equals(authHeader)) {
        writeJson(exchange, 401, Map.of("code", 16, "message", "unauthenticated"));
        return;
      }

      String method = exchange.getRequestMethod();
      String path = exchange.getRequestURI().getPath();
      String rawBody = new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8);

      java.util.regex.Matcher passkeyPath = PASSKEY_PATH.matcher(path);
      if (passkeyPath.matches()) {
        handlePasskeys(exchange, method, passkeyPath.group(1), passkeyPath.group(2), rawBody);
      } else if ("PATCH".equals(method) && path.startsWith("/v2/sessions/")) {
        handlePatchSession(exchange, path, rawBody);
      } else if ("POST".equals(method) && "/v2/sessions".equals(path)) {
        handleCreateSession(exchange, rawBody);
      } else if ("GET".equals(method) && path.startsWith("/v2/sessions/")) {
        handleValidateSession(exchange, path);
      } else if ("DELETE".equals(method) && path.startsWith("/v2/sessions/")) {
        handleDeleteSession(exchange, path, rawBody);
      } else if ("GET".equals(method) && "/v2/settings/password/complexity".equals(path)) {
        if (PASSWORD_POLICY_UNAVAILABLE.get()) {
          writeJson(exchange, 500, Map.of("code", 13, "message", "internal"));
        } else {
          writeJson(
              exchange,
              200,
              Map.of(
                  "settings",
                  Map.of(
                      "minLength", "8",
                      "requiresUppercase", true,
                      "requiresLowercase", true,
                      "requiresNumber", true,
                      "requiresSymbol", true)));
        }
      } else if ("POST".equals(method) && "/v2/users".equals(path)) {
        handleSearchUsers(exchange, rawBody);
      } else if ("POST".equals(method) && "/v2/users/human".equals(path)) {
        handleCreateHumanUser(exchange, rawBody);
      } else if ("GET".equals(method) && path.startsWith("/v2/users/")) {
        handleGetUser(exchange, path);
      } else if ("POST".equals(method) && "/v2/idp_intents".equals(path)) {
        handleStartIdpIntent(exchange, rawBody);
      } else if ("POST".equals(method) && path.startsWith("/v2/idp_intents/")) {
        handleRetrieveIdpIntent(exchange, path, rawBody);
      } else {
        writeJson(exchange, 404, Map.of("code", 5, "message", "not found"));
      }
    }

    private static final java.util.regex.Pattern PASSKEY_PATH =
        java.util.regex.Pattern.compile("^/v2/users/([^/]+)/passkeys(?:/([^/]+))?$");

    private static void handlePasskeys(
        HttpExchange exchange, String method, String userId, String sub, String rawBody)
        throws IOException {
      MockUser user = USERS_BY_ID.get(userId);
      if (user == null) {
        writeJson(exchange, 404, Map.of("code", 5, "message", "user not found"));
        return;
      }
      if ("POST".equals(method) && sub == null) {
        LAST_PASSKEY_REGISTER.set(rawBody);
        String domain = MAPPER.readTree(rawBody).path("domain").asString("");
        if (!PASSKEY_DOMAIN.equals(domain)) {
          writeJson(exchange, 400, Map.of("code", 3, "message", "domain not trusted"));
          return;
        }
        String passkeyId = "pk-" + UUID.randomUUID().toString().substring(0, 8);
        PASSKEYS.put(passkeyId, new MockPasskey(passkeyId, userId, null, null, false));
        Map<String, Object> publicKey = new HashMap<>();
        publicKey.put("challenge", "cmVnLWNoYWw");
        publicKey.put("rp", Map.of("id", domain, "name", "ZITADEL"));
        publicKey.put(
            "user",
            Map.of("id", "dXNlcg", "name", user.username(), "displayName", user.displayName()));
        publicKey.put("pubKeyCredParams", List.of(Map.of("type", "public-key", "alg", -7)));
        publicKey.put("timeout", 60000);
        publicKey.put("authenticatorSelection", Map.of("userVerification", "required"));
        publicKey.put("attestation", "none");
        writeJson(
            exchange,
            200,
            Map.of(
                "passkeyId",
                passkeyId,
                "publicKeyCredentialCreationOptions",
                Map.of("publicKey", publicKey)));
        return;
      }
      if ("POST".equals(method) && "_search".equals(sub)) {
        List<Map<String, Object>> result =
            PASSKEYS.values().stream()
                .filter(pk -> pk.userId().equals(userId))
                .map(pk -> {
                  Map<String, Object> m = new HashMap<>();
                  m.put("id", pk.passkeyId());
                  m.put(
                      "state",
                      pk.ready() ? "AUTH_FACTOR_STATE_READY" : "AUTH_FACTOR_STATE_NOT_READY");
                  if (pk.name() != null) {
                    m.put("name", pk.name());
                  }
                  return m;
                })
                .toList();
        writeJson(exchange, 200, Map.of("details", Map.of(), "result", result));
        return;
      }
      MockPasskey existing = sub == null ? null : PASSKEYS.get(sub);
      if (existing == null || !existing.userId().equals(userId)) {
        writeJson(exchange, 404, Map.of("code", 5, "message", "passkey not found"));
        return;
      }
      if ("POST".equals(method)) {
        LAST_PASSKEY_VERIFY.set(rawBody);
        JsonNode root = MAPPER.readTree(rawBody);
        JsonNode credential = root.path("publicKeyCredential");
        String name = root.path("passkeyName").asString("");
        if (existing.ready()
            || name.isBlank()
            || credential.path("response").path("attestationObject").asString("").isBlank()) {
          writeJson(exchange, 400, Map.of("code", 9, "message", "invalid passkey"));
          return;
        }
        PASSKEYS.put(
            sub, new MockPasskey(sub, userId, name, credential.path("id").asString(""), true));
        writeJson(exchange, 200, Map.of("details", Map.of()));
        return;
      }
      if ("DELETE".equals(method)) {
        PASSKEYS.remove(sub);
        writeJson(exchange, 200, Map.of("details", Map.of()));
        return;
      }
      writeJson(exchange, 404, Map.of("code", 5, "message", "not found"));
    }

    private static void handlePatchSession(HttpExchange exchange, String path, String rawBody)
        throws IOException {
      SESSION_PATCH_CALLS.incrementAndGet();
      LAST_SESSION_PATCH.set(rawBody);
      String sid = path.substring("/v2/sessions/".length());
      MockSession s = SESSIONS.get(sid);
      JsonNode assertion =
          MAPPER.readTree(rawBody).path("checks").path("webAuthN").path("credentialAssertionData");
      String credentialId = assertion.path("id").asString("");
      boolean knownCredential =
          s != null
              && PASSKEYS.values().stream()
                  .anyMatch(pk ->
                      pk.ready()
                          && pk.userId().equals(s.userId())
                          && pk.credentialId().equals(credentialId));
      if (s == null
          || s.hasVerifiedFactor()
          || !knownCredential
          || !VALID_SIGNATURE.equals(assertion.path("response").path("signature").asString(""))) {
        writeJson(exchange, 400, Map.of("code", 9, "message", "webauthn check failed"));
        return;
      }
      String tok = "stoken-" + UUID.randomUUID().toString().replace("-", "");
      SESSIONS.put(
          sid,
          new MockSession(
              sid, tok, s.userId(), s.loginName(), s.displayName(), s.expiresAt(), true));
      WEBAUTHN_VERIFIED.add(sid);
      writeJson(exchange, 200, Map.of("details", Map.of(), "sessionToken", tok));
    }

    private static void handleSearchUsers(HttpExchange exchange, String rawBody)
        throws IOException {
      SEARCH_REQUESTS.incrementAndGet();
      JsonNode emailQuery = MAPPER.readTree(rawBody).path("queries").path(0).path("emailQuery");
      String email = emailQuery.path("emailAddress").asString("");
      List<Map<String, Object>> result =
          USERS_BY_ID.values().stream()
              .filter(u -> u.email().equalsIgnoreCase(email))
              .map(u ->
                  Map.<String, Object>of(
                      "userId", u.userId(),
                      "username", u.username(),
                      "preferredLoginName", u.username()))
              .toList();
      writeJson(
          exchange,
          200,
          Map.of(
              "details", Map.of("totalResult", String.valueOf(result.size())), "result", result));
    }

    private static void handleCreateSession(HttpExchange exchange, String rawBody)
        throws IOException {
      JsonNode root = MAPPER.readTree(rawBody);
      JsonNode checks = root.path("checks");
      JsonNode userCheck = checks.path("user");

      if (checks.has("password")) {
        String loginName = userCheck.path("loginName").asString("");
        String password = checks.path("password").path("password").asString("");
        // Like the production instance: session checks resolve usernames, not email addresses.
        MockUser matched =
            USERS_BY_ID.values().stream()
                .filter(u -> u.username().equalsIgnoreCase(loginName))
                .findFirst()
                .orElse(null);
        if (matched == null) {
          writeJson(exchange, 404, Map.of("code", 5, "message", "user not found"));
          return;
        }
        if (matched.password() == null || !matched.password().equals(password)) {
          writeJson(exchange, 400, Map.of("code", 9, "message", "password is invalid"));
          return;
        }
        String sid = "sess-" + UUID.randomUUID().toString().replace("-", "");
        String tok = "stoken-" + UUID.randomUUID().toString().replace("-", "");
        SESSIONS.put(
            sid,
            new MockSession(
                sid,
                tok,
                matched.userId(),
                matched.email(),
                matched.displayName(),
                Instant.now().plusSeconds(3600),
                true));
        writeJson(exchange, 200, Map.of("sessionId", sid, "sessionToken", tok));
        return;
      }

      if (checks.has("idpIntent")) {
        String userId = userCheck.path("userId").asString("");
        String intentId = checks.path("idpIntent").path("idpIntentId").asString("");
        String intentToken = checks.path("idpIntent").path("idpIntentToken").asString("");
        MockUser user = USERS_BY_ID.get(userId);
        MockIdpIntent intent = IDP_INTENTS.get(intentId);
        if (user == null || intent == null || !intent.intentToken().equals(intentToken)) {
          writeJson(exchange, 400, Map.of("code", 9, "message", "invalid idp intent"));
          return;
        }
        String sid = "sess-" + UUID.randomUUID().toString().replace("-", "");
        String tok = "stoken-" + UUID.randomUUID().toString().replace("-", "");
        SESSIONS.put(
            sid,
            new MockSession(
                sid,
                tok,
                user.userId(),
                user.email(),
                user.displayName(),
                Instant.now().plusSeconds(3600),
                true));
        writeJson(exchange, 200, Map.of("sessionId", sid, "sessionToken", tok));
        return;
      }

      JsonNode webAuthN = root.path("challenges").path("webAuthN");
      if (webAuthN.isObject() && checks.size() == 1 && userCheck.has("loginName")) {
        LAST_WEBAUTHN_SESSION_CREATE.set(rawBody);
        String loginName = userCheck.path("loginName").asString("");
        MockUser matched =
            USERS_BY_ID.values().stream()
                .filter(u -> u.username().equalsIgnoreCase(loginName))
                .findFirst()
                .orElse(null);
        if (matched == null) {
          writeJson(exchange, 404, Map.of("code", 5, "message", "user not found"));
          return;
        }
        List<Map<String, Object>> allowed =
            PASSKEYS.values().stream()
                .filter(pk -> pk.ready() && pk.userId().equals(matched.userId()))
                .map(pk -> Map.<String, Object>of("type", "public-key", "id", pk.credentialId()))
                .toList();
        if (!PASSKEY_DOMAIN.equals(webAuthN.path("domain").asString(""))) {
          writeJson(exchange, 400, Map.of("code", 9, "message", "webauthn not possible"));
          return;
        }
        if (allowed.isEmpty()) {
          // Real Zitadel answers a user without passkeys with an internal error.
          writeJson(exchange, 500, zitadelError(13, "WEBAU-4G8sw", "WebAuthN begin login failed"));
          return;
        }
        String sid = "sess-" + UUID.randomUUID().toString().replace("-", "");
        String tok = "stoken-" + UUID.randomUUID().toString().replace("-", "");
        SESSIONS.put(
            sid,
            new MockSession(
                sid,
                tok,
                matched.userId(),
                matched.username(),
                matched.displayName(),
                Instant.now().plusSeconds(3600),
                false));
        Map<String, Object> publicKey = new HashMap<>();
        publicKey.put("challenge", "bG9naW4tY2hhbA");
        publicKey.put("rpId", PASSKEY_DOMAIN);
        publicKey.put("timeout", 60000);
        publicKey.put("userVerification", "required");
        publicKey.put("allowCredentials", allowed);
        writeJson(
            exchange,
            200,
            Map.of(
                "sessionId",
                sid,
                "sessionToken",
                tok,
                "challenges",
                Map.of(
                    "webAuthN",
                    Map.of("publicKeyCredentialRequestOptions", Map.of("publicKey", publicKey)))));
        return;
      }

      writeJson(exchange, 400, Map.of("code", 3, "message", "unsupported checks"));
    }

    private static void handleValidateSession(HttpExchange exchange, String path)
        throws IOException {
      VALIDATE_SESSION_CALLS.incrementAndGet();
      String sid = path.substring("/v2/sessions/".length());
      String query = exchange.getRequestURI().getRawQuery();
      String token = null;
      if (query != null) {
        for (String pair : query.split("&")) {
          String[] kv = pair.split("=", 2);
          if (kv.length == 2 && "sessionToken".equals(kv[0])) {
            token = URLDecoder.decode(kv[1], StandardCharsets.UTF_8);
          }
        }
      }
      MockSession s = SESSIONS.get(sid);
      if (s == null || token == null || !s.sessionToken().equals(token)) {
        writeJson(exchange, 404, Map.of("code", 5, "message", "session not found"));
        return;
      }
      Map<String, Object> factors = new HashMap<>();
      factors.put(
          "user",
          Map.of("id", s.userId(), "loginName", s.loginName(), "displayName", s.displayName()));
      if (s.hasVerifiedFactor()) {
        factors.put(
            WEBAUTHN_VERIFIED.contains(sid) ? "webAuthN" : "password",
            Map.of("verifiedAt", Instant.now().toString()));
      }
      writeJson(
          exchange,
          200,
          Map.of(
              "session",
              Map.of(
                  "id",
                  s.sessionId(),
                  "expirationDate",
                  s.expiresAt().toString(),
                  "factors",
                  factors)));
    }

    private static void handleDeleteSession(HttpExchange exchange, String path, String rawBody)
        throws IOException {
      TERMINATE_SESSION_CALLS.incrementAndGet();
      String sid = path.substring("/v2/sessions/".length());
      JsonNode root = MAPPER.readTree(rawBody);
      String token = root.path("sessionToken").asString("");
      MockSession existing = SESSIONS.get(sid);
      if (existing != null && existing.sessionToken().equals(token)) {
        SESSIONS.remove(sid);
      }
      writeJson(exchange, 200, Map.of("details", Map.of()));
    }

    private static void handleCreateHumanUser(HttpExchange exchange, String rawBody)
        throws IOException {
      CREATE_USER_CALLS.incrementAndGet();
      JsonNode root = MAPPER.readTree(rawBody);
      String orgId = root.path("organization").path("orgId").asString("");
      if (!orgId.isBlank()) {
        LAST_CREATED_ORG_IDS.add(orgId);
      }
      String email = root.path("email").path("email").asString("").trim();
      String givenName = root.path("profile").path("givenName").asString("").trim();
      String familyName = root.path("profile").path("familyName").asString("").trim();
      String displayName = root.path("profile").path("displayName").asString("").trim();
      if (givenName.isBlank() || familyName.isBlank() || email.isBlank()) {
        writeJson(exchange, 400, Map.of("code", 3, "message", "missing required profile fields"));
        return;
      }
      if (USERS_BY_EMAIL.containsKey(email.toLowerCase())) {
        writeJson(exchange, 409, Map.of("code", 6, "message", "User already exists"));
        return;
      }
      String password =
          root.has("password") ? root.path("password").path("password").asString("") : null;
      if (password != null && !password.matches(".*[A-Z].*")) {
        writeJson(
            exchange, 400, zitadelError(3, "COMMA-VoaRj", "Password must contain upper case"));
        return;
      }
      if (password != null && !password.matches(".*[^A-Za-z0-9].*")) {
        writeJson(exchange, 400, zitadelError(3, "COMMA-ZDLwA", "Password must contain symbol"));
        return;
      }
      String idpId = null;
      String idpUserId = null;
      if (root.has("idpLinks")
          && root.path("idpLinks").isArray()
          && !root.path("idpLinks").isEmpty()) {
        JsonNode link = root.path("idpLinks").get(0);
        idpId = link.path("idpId").asString("");
        idpUserId = link.path("userId").asString("");
      }
      String userId = "zit-" + UUID.randomUUID().toString().substring(0, 8);
      MockUser created =
          new MockUser(
              userId,
              email,
              email,
              password,
              givenName,
              familyName,
              displayName.isBlank() ? givenName + " " + familyName : displayName,
              idpId,
              idpUserId);
      seedUser(created);
      writeJson(exchange, 200, Map.of("userId", userId));
    }

    private static void handleGetUser(HttpExchange exchange, String path) throws IOException {
      String userId = path.substring("/v2/users/".length());
      MockUser user = USERS_BY_ID.get(userId);
      if (user == null) {
        writeJson(exchange, 404, Map.of("code", 5, "message", "user not found"));
        return;
      }
      writeJson(
          exchange,
          200,
          Map.of(
              "user",
              Map.of(
                  "userId",
                  user.userId(),
                  "username",
                  user.username(),
                  "human",
                  Map.of(
                      "profile",
                      Map.of(
                          "givenName",
                          user.givenName(),
                          "familyName",
                          user.familyName(),
                          "displayName",
                          user.displayName()),
                      "email",
                      Map.of("email", user.email(), "isVerified", true)))));
    }

    private static void handleStartIdpIntent(HttpExchange exchange, String rawBody)
        throws IOException {
      JsonNode root = MAPPER.readTree(rawBody);
      String idpId = root.path("idpId").asString("");
      String successUrl = root.path("urls").path("successUrl").asString("");
      if (idpId.isBlank() || successUrl.isBlank()) {
        writeJson(exchange, 400, Map.of("code", 3, "message", "invalid idp intent request"));
        return;
      }
      String authUrl =
          OVERRIDE_AUTH_URL.get() != null
              ? OVERRIDE_AUTH_URL.get()
              : "https://idp.example.test/authorize?idpId=" + idpId;
      writeJson(exchange, 200, Map.of("authUrl", authUrl));
    }

    private static void handleRetrieveIdpIntent(HttpExchange exchange, String path, String rawBody)
        throws IOException {
      String intentId = path.substring("/v2/idp_intents/".length());
      JsonNode root = MAPPER.readTree(rawBody);
      String token = root.path("idpIntentToken").asString("");
      MockIdpIntent intent = IDP_INTENTS.get(intentId);
      if (intent == null || !intent.intentToken().equals(token)) {
        writeJson(exchange, 404, Map.of("code", 5, "message", "intent not found"));
        return;
      }
      Map<String, Object> body = new HashMap<>();
      if (intent.linkedUserId() != null) {
        body.put("userId", intent.linkedUserId());
      }
      Map<String, Object> idpInfo = new HashMap<>();
      idpInfo.put("idpId", intent.idpId());
      idpInfo.put("userId", intent.idpUserId());
      idpInfo.put("userName", intent.idpUserName());
      body.put("idpInformation", idpInfo);

      Map<String, Object> profile = new HashMap<>();
      if (intent.givenName() != null) {
        profile.put("givenName", intent.givenName());
      }
      if (intent.familyName() != null) {
        profile.put("familyName", intent.familyName());
      }
      if (intent.displayName() != null) {
        profile.put("displayName", intent.displayName());
      }
      Map<String, Object> addHuman = new HashMap<>();
      addHuman.put("profile", profile);
      if (intent.email() != null) {
        addHuman.put("email", Map.of("email", intent.email(), "isVerified", true));
      }
      body.put("addHumanUser", addHuman);
      writeJson(exchange, 200, body);
    }

    static final java.util.concurrent.atomic.AtomicBoolean PASSWORD_POLICY_UNAVAILABLE =
        new java.util.concurrent.atomic.AtomicBoolean(false);

    /** Error body in the shape real Zitadel sends (gRPC code, message with id, details). */
    private static Map<String, Object> zitadelError(int code, String id, String message) {
      return Map.of(
          "code",
          code,
          "message",
          message + " (" + id + ")",
          "details",
          List.of(
              Map.of(
                  "@type", "type.googleapis.com/zitadel.v1.ErrorDetail",
                  "id", id,
                  "message", message)));
    }

    private static void writeJson(HttpExchange exchange, int status, Object payload)
        throws IOException {
      byte[] bytes = MAPPER.writeValueAsBytes(payload);
      exchange.getResponseHeaders().set("Content-Type", "application/json");
      exchange.sendResponseHeaders(status, bytes.length);
      try (OutputStream out = exchange.getResponseBody()) {
        out.write(bytes);
      }
    }
  }

  private static final class CapturingLogHandler extends Handler {
    private final List<String> messages = Collections.synchronizedList(new ArrayList<>());

    @Override
    public void publish(LogRecord record) {
      if (record != null && record.getMessage() != null) {
        messages.add(record.getMessage());
      }
    }

    @Override
    public void flush() {}

    @Override
    public void close() {}

    String joinedLogs() {
      synchronized (messages) {
        return String.join("\n", messages);
      }
    }
  }

  private static void assertNoSecretsInText(String text, String... secrets) {
    for (String secret : secrets) {
      if (secret != null && !secret.isEmpty()) {
        assertFalse(text.contains(secret), "Leaked secret value in output/logs");
      }
    }
  }

  @Test
  void configEndpointExposesAuthFlagsWithoutLeakingSecrets() {
    String body =
        given()
            .when()
            .get("/api/config")
            .then()
            .statusCode(200)
            .body("authMode", equalTo("zitadel"))
            .body("passwordLoginEnabled", equalTo(true))
            .body("registrationEnabled", equalTo(true))
            .body("googleLoginEnabled", equalTo(true))
            .body("$", not(hasKey("appleLoginEnabled")))
            .extract()
            .asString();

    assertNoSecretsInText(body, SERVICE_TOKEN, GOOGLE_IDP_ID, BOOTSTRAP_ADMIN_EMAIL);
  }

  @Test
  void emailLoginResolvesLoginNameViaUserSearchWhileUsernameLoginSkipsIt() {
    MockZitadelServerResource.seedUser(
        new MockZitadelServerResource.MockUser(
            "zit-erika-01",
            "erika",
            "Erika.Mail@Example.test",
            "ErikaPass!123",
            "Erika",
            "Muster",
            "Erika Muster",
            null,
            null));

    given()
        .contentType(ContentType.JSON)
        .body(Map.of("identifier", "erika", "password", "ErikaPass!123"))
        .when()
        .post("/api/auth/login")
        .then()
        .statusCode(200);
    assertEquals(0, MockZitadelServerResource.SEARCH_REQUESTS.get());

    given()
        .contentType(ContentType.JSON)
        .body(Map.of("identifier", "erika.mail@example.test", "password", "ErikaPass!123"))
        .when()
        .post("/api/auth/login")
        .then()
        .statusCode(200)
        .body("email", equalTo("Erika.Mail@Example.test"));
    assertEquals(1, MockZitadelServerResource.SEARCH_REQUESTS.get());

    given()
        .contentType(ContentType.JSON)
        .body(Map.of("identifier", "erika.mail@example.test", "password", "WrongPass!123"))
        .when()
        .post("/api/auth/login")
        .then()
        .statusCode(401)
        .body("error.code", equalTo("invalid_credentials"));

    assertNoSecretsInText(logHandler.joinedLogs(), "erika.mail@example.test", "ErikaPass!123");
  }

  @Test
  void passwordLoginSetsHttpOnlyCookieAndAuthenticatesMeWithCacheAndLogoutEviction() {
    String secretPassword = "MySuperSecretPassword!99";
    MockZitadelServerResource.seedUser(
        new MockZitadelServerResource.MockUser(
            "zit-alice-01",
            "alice",
            "alice@example.test",
            secretPassword,
            "Alice",
            "Muster",
            "Alice Muster",
            null,
            null));

    Response loginResp =
        given()
            .contentType(ContentType.JSON)
            .body(Map.of("identifier", "alice@example.test", "password", secretPassword))
            .when()
            .post("/api/auth/login")
            .then()
            .statusCode(200)
            .body("email", equalTo("alice@example.test"))
            .body("displayName", equalTo("Alice Muster"))
            .body("roles[0]", equalTo("pending"))
            .extract()
            .response();

    String setCookie = loginResp.getHeader("Set-Cookie");
    assertNotNull(setCookie);
    assertTrue(setCookie.contains("BAR_SESSION="));
    assertTrue(setCookie.contains("HttpOnly"));
    assertTrue(setCookie.contains("SameSite=Lax"));
    assertTrue(setCookie.contains("Path=/"));
    assertTrue(setCookie.contains("Max-Age=604800"));
    assertTrue(setCookie.contains("Secure"));

    String sessionCookie = loginResp.getCookie(ZitadelSessionService.SESSION_COOKIE_NAME);
    assertNotNull(sessionCookie);
    assertTrue(sessionCookie.contains("."));
    String rawSessionToken = sessionCookie.substring(sessionCookie.indexOf('.') + 1);

    int callsBeforeMe = MockZitadelServerResource.validateSessionCalls();

    // First /api/me hits cache populated at login (or validates once) and second definitely hits
    // cache
    given()
        .cookie(ZitadelSessionService.SESSION_COOKIE_NAME, sessionCookie)
        .when()
        .get("/api/me")
        .then()
        .statusCode(200)
        .body("email", equalTo("alice@example.test"));

    int callsAfterFirstMe = MockZitadelServerResource.validateSessionCalls();

    given()
        .cookie(ZitadelSessionService.SESSION_COOKIE_NAME, sessionCookie)
        .when()
        .get("/api/me")
        .then()
        .statusCode(200)
        .body("email", equalTo("alice@example.test"));

    assertEquals(
        callsAfterFirstMe,
        MockZitadelServerResource.validateSessionCalls(),
        "Second /api/me within 30s must hit validation cache");
    assertTrue(callsAfterFirstMe <= callsBeforeMe + 1);

    // Logout without CSRF header must be rejected with 403
    given()
        .cookie(ZitadelSessionService.SESSION_COOKIE_NAME, sessionCookie)
        .when()
        .post("/api/auth/logout")
        .then()
        .statusCode(403)
        .body("error.code", equalTo("csrf_rejected"));

    // Logout with CSRF header terminates Zitadel session, evicts cache, and clears cookie
    Response logoutResp =
        given()
            .cookie(ZitadelSessionService.SESSION_COOKIE_NAME, sessionCookie)
            .header(
                ZitadelSessionHttpAuthenticationMechanism.CSRF_HEADER_NAME,
                ZitadelSessionHttpAuthenticationMechanism.CSRF_HEADER_VALUE)
            .when()
            .post("/api/auth/logout")
            .then()
            .statusCode(204)
            .extract()
            .response();

    String clearCookie = logoutResp.getHeader("Set-Cookie");
    assertNotNull(clearCookie);
    assertTrue(clearCookie.contains("BAR_SESSION="));
    assertTrue(clearCookie.contains("Max-Age=0"));
    assertEquals(1, MockZitadelServerResource.terminateSessionCalls());

    // Old cookie must immediately fail with 401 after cache eviction
    given()
        .cookie(ZitadelSessionService.SESSION_COOKIE_NAME, sessionCookie)
        .when()
        .get("/api/me")
        .then()
        .statusCode(401);

    assertNoSecretsInText(
        logHandler.joinedLogs(), SERVICE_TOKEN, secretPassword, rawSessionToken, sessionCookie);
  }

  @Test
  void invalidCredentialsReturnUniform401WithoutUserEnumeration() {
    MockZitadelServerResource.seedUser(
        new MockZitadelServerResource.MockUser(
            "zit-bob-01",
            "bob",
            "bob@example.test",
            "CorrectPassword!1",
            "Bob",
            "User",
            "Bob User",
            null,
            null));

    String wrongPassResponse =
        given()
            .contentType(ContentType.JSON)
            .body(Map.of("identifier", "bob@example.test", "password", "WrongPassword!2"))
            .when()
            .post("/api/auth/login")
            .then()
            .statusCode(401)
            .body("error.code", equalTo("invalid_credentials"))
            .body("error.message", equalTo("E-Mail/Benutzername oder Passwort ungültig"))
            .extract()
            .asString();

    String unknownUserResponse =
        given()
            .contentType(ContentType.JSON)
            .body(Map.of("identifier", "nobody@example.test", "password", "WrongPassword!2"))
            .when()
            .post("/api/auth/login")
            .then()
            .statusCode(401)
            .body("error.code", equalTo("invalid_credentials"))
            .body("error.message", equalTo("E-Mail/Benutzername oder Passwort ungültig"))
            .extract()
            .asString();

    assertEquals(wrongPassResponse, unknownUserResponse);
    assertNoSecretsInText(
        logHandler.joinedLogs(), SERVICE_TOKEN, "WrongPassword!2", "CorrectPassword!1");
  }

  @Test
  void registrationCreatesPendingOrBootstrapAdminAndRejectsDuplicate409() {
    String pw = "StrongPass123!";
    Response regResp =
        given()
            .contentType(ContentType.JSON)
            .body(
                Map.of(
                    "email", "newmember@example.test",
                    "password", pw,
                    "givenName", "Clara",
                    "familyName", "Test"))
            .when()
            .post("/api/auth/register")
            .then()
            .statusCode(201)
            .body("email", equalTo("newmember@example.test"))
            .body("displayName", equalTo("Clara Test"))
            .body("roles[0]", equalTo("pending"))
            .extract()
            .response();

    assertNotNull(regResp.getCookie(ZitadelSessionService.SESSION_COOKIE_NAME));
    assertTrue(MockZitadelServerResource.LAST_CREATED_ORG_IDS.contains(ORG_ID));

    // Duplicate registration returns 409 conflict
    given()
        .contentType(ContentType.JSON)
        .body(
            Map.of(
                "email", "newmember@example.test",
                "password", pw,
                "givenName", "Clara",
                "familyName", "Duplicate"))
        .when()
        .post("/api/auth/register")
        .then()
        .statusCode(409)
        .body("error.code", equalTo("account_exists"))
        .body("error.message", equalTo("Ein Konto mit dieser E-Mail existiert bereits"));

    // Bootstrap admin email receives full admin roles
    Response adminResp =
        given()
            .contentType(ContentType.JSON)
            .body(
                Map.of(
                    "email",
                    BOOTSTRAP_ADMIN_EMAIL,
                    "password",
                    pw,
                    "givenName",
                    "Boss",
                    "familyName",
                    "Admin"))
            .when()
            .post("/api/auth/register")
            .then()
            .statusCode(201)
            .body("email", equalTo(BOOTSTRAP_ADMIN_EMAIL))
            .extract()
            .response();

    List<String> roles = adminResp.jsonPath().getList("roles");
    assertTrue(roles.contains(Role.ADMIN.value()));
    assertTrue(roles.contains(Role.MEMBER.value()));
    assertNoSecretsInText(logHandler.joinedLogs(), SERVICE_TOKEN, pw);
  }

  @Test
  void weakPasswordIsRejectedWithTheZitadelPolicyRequirements() {
    int callsBefore = MockZitadelServerResource.CREATE_USER_CALLS.get();
    given()
        .contentType(ContentType.JSON)
        .body(
            Map.of(
                "email", "weakpw@example.test",
                "password", "alllowercase1!",
                "givenName", "Wanda",
                "familyName", "Weak"))
        .when()
        .post("/api/auth/register")
        .then()
        .statusCode(400)
        .body("error.code", equalTo("weak_password"))
        .body(
            "error.message",
            equalTo(
                "Das Passwort erfüllt die Anforderungen nicht. Es braucht mindestens 8 Zeichen,"
                    + " Großbuchstaben, Kleinbuchstaben, eine Zahl und ein Sonderzeichen."))
        .body("error.message", not(containsString("alllowercase1!")));
    assertEquals(callsBefore + 1, MockZitadelServerResource.CREATE_USER_CALLS.get());
  }

  @Test
  void weakPasswordFallsBackToAGenericHintWhenThePolicyCannotBeLoaded() {
    MockZitadelServerResource.PASSWORD_POLICY_UNAVAILABLE.set(true);
    try {
      given()
          .contentType(ContentType.JSON)
          .body(
              Map.of(
                  "email", "weakpw2@example.test",
                  "password", "NoSymbolHere123",
                  "givenName", "Wanda",
                  "familyName", "Weak"))
          .when()
          .post("/api/auth/register")
          .then()
          .statusCode(400)
          .body("error.code", equalTo("weak_password"))
          .body(
              "error.message",
              equalTo(
                  "Das Passwort erfüllt die Anforderungen nicht. Verwende Groß- und"
                      + " Kleinbuchstaben, Zahlen und Sonderzeichen."));
    } finally {
      MockZitadelServerResource.PASSWORD_POLICY_UNAVAILABLE.set(false);
    }
  }

  @Test
  void inputValidationRejectsMalformedAndBoundaryPayloads() {
    // Blank login identifier
    given()
        .contentType(ContentType.JSON)
        .body(Map.of("identifier", "   ", "password", "ValidPass123"))
        .when()
        .post("/api/auth/login")
        .then()
        .statusCode(400);

    // Password too long on login (> 128)
    given()
        .contentType(ContentType.JSON)
        .body(Map.of("identifier", "a@b.de", "password", "x".repeat(129)))
        .when()
        .post("/api/auth/login")
        .then()
        .statusCode(400);

    // Password too short on register (< 8)
    given()
        .contentType(ContentType.JSON)
        .body(
            Map.of(
                "email", "short@example.test",
                "password", "1234567",
                "givenName", "A",
                "familyName", "B"))
        .when()
        .post("/api/auth/register")
        .then()
        .statusCode(400);

    // Control char in name
    given()
        .contentType(ContentType.JSON)
        .body(
            Map.of(
                "email", "ctrl@example.test",
                "password", "ValidPass123",
                "givenName", "Bad\nName",
                "familyName", "User"))
        .when()
        .post("/api/auth/register")
        .then()
        .statusCode(400);

    // Name > 80 chars
    given()
        .contentType(ContentType.JSON)
        .body(
            Map.of(
                "email", "long@example.test",
                "password", "ValidPass123",
                "givenName", "A".repeat(81),
                "familyName", "User"))
        .when()
        .post("/api/auth/register")
        .then()
        .statusCode(400);

    // Invalid IDP provider
    given()
        .contentType(ContentType.JSON)
        .body(Map.of("provider", "facebook"))
        .when()
        .post("/api/auth/idp/start")
        .then()
        .statusCode(400)
        .body("error.code", equalTo("invalid_provider"));
  }

  @Test
  void idpIntentStartAndCallbacksCoverExistingNewWithoutNameAccountExistsAndCsrf() {
    // 1. Start Google IDP intent
    Response startGoogle =
        given()
            .contentType(ContentType.JSON)
            .body(Map.of("provider", "google"))
            .when()
            .post("/api/auth/idp/start")
            .then()
            .statusCode(200)
            .body("authUrl", containsString("https://idp.example.test/authorize"))
            .extract()
            .response();

    String stateCookie = startGoogle.getCookie(ZitadelSessionService.IDP_STATE_COOKIE_NAME);
    assertNotNull(stateCookie);
    String stateHeader = startGoogle.getHeader("Set-Cookie");
    assertTrue(stateHeader.contains("Path=/api/auth/idp"));
    assertTrue(stateHeader.contains("Max-Age=600"));
    assertTrue(stateHeader.contains("HttpOnly"));
    assertTrue(stateHeader.contains("SameSite=Lax"));

    // 2. Callback with invalid CSRF state -> 303 /login?authError=invalid_state
    given()
        .redirects()
        .follow(false)
        .cookie(ZitadelSessionService.IDP_STATE_COOKIE_NAME, stateCookie)
        .queryParam("state", "tampered-state")
        .queryParam("id", "intent-1")
        .queryParam("token", "intent-secret-token-1")
        .when()
        .get("/api/auth/idp/callback")
        .then()
        .statusCode(303)
        .header("Location", containsString("/login?authError=invalid_state"))
        .header("Set-Cookie", containsString("Max-Age=0"));

    // 3. Callback with existing Zitadel user
    MockZitadelServerResource.seedUser(
        new MockZitadelServerResource.MockUser(
            "zit-google-existing",
            "guser",
            "guser@example.test",
            null,
            "Gabi",
            "Google",
            "Gabi Google",
            GOOGLE_IDP_ID,
            "g-sub-1"));
    MockZitadelServerResource.seedIdpIntent(
        new MockZitadelServerResource.MockIdpIntent(
            "intent-existing",
            "intent-tok-existing-secret",
            "zit-google-existing",
            GOOGLE_IDP_ID,
            "g-sub-1",
            "guser@example.test",
            "guser@example.test",
            "Gabi",
            "Google",
            "Gabi Google"));

    Response existingCb =
        given()
            .redirects()
            .follow(false)
            .cookie(ZitadelSessionService.IDP_STATE_COOKIE_NAME, stateCookie)
            .queryParam("state", stateCookie)
            .queryParam("id", "intent-existing")
            .queryParam("token", "intent-tok-existing-secret")
            .when()
            .get("/api/auth/idp/callback")
            .then()
            .statusCode(303)
            .header("Location", not(containsString("authError")))
            .extract()
            .response();

    String existingSessionCookie = existingCb.getCookie(ZitadelSessionService.SESSION_COOKIE_NAME);
    assertNotNull(existingSessionCookie);
    given()
        .cookie(ZitadelSessionService.SESSION_COOKIE_NAME, existingSessionCookie)
        .when()
        .get("/api/me")
        .then()
        .statusCode(200)
        .body("email", equalTo("guser@example.test"));

    // 4. Apple is no longer a supported provider
    given()
        .contentType(ContentType.JSON)
        .body(Map.of("provider", "apple"))
        .when()
        .post("/api/auth/idp/start")
        .then()
        .statusCode(400)
        .body("error.code", equalTo("invalid_provider"));

    // 5. New Google user WITHOUT givenName/familyName/displayName -> name fallback
    Response startNew =
        given()
            .contentType(ContentType.JSON)
            .body(Map.of("provider", "google"))
            .when()
            .post("/api/auth/idp/start")
            .then()
            .statusCode(200)
            .body("authUrl", containsString("https://idp.example.test/authorize"))
            .extract()
            .response();
    String newState = startNew.getCookie(ZitadelSessionService.IDP_STATE_COOKIE_NAME);

    MockZitadelServerResource.seedIdpIntent(
        new MockZitadelServerResource.MockIdpIntent(
            "intent-new-noname",
            "intent-tok-new-secret",
            null, // new user
            GOOGLE_IDP_ID,
            "g-sub-new",
            "noname.user@example.test",
            "noname.user@example.test",
            null, // no givenName
            null, // no familyName
            null)); // no displayName

    Response newCb =
        given()
            .redirects()
            .follow(false)
            .cookie(ZitadelSessionService.IDP_STATE_COOKIE_NAME, newState)
            .queryParam("state", newState)
            .queryParam("id", "intent-new-noname")
            .queryParam("token", "intent-tok-new-secret")
            .when()
            .get("/api/auth/idp/callback")
            .then()
            .statusCode(303)
            .header("Location", not(containsString("authError")))
            .extract()
            .response();

    String newSessionCookie = newCb.getCookie(ZitadelSessionService.SESSION_COOKIE_NAME);
    assertNotNull(newSessionCookie);
    given()
        .cookie(ZitadelSessionService.SESSION_COOKIE_NAME, newSessionCookie)
        .when()
        .get("/api/me")
        .then()
        .statusCode(200)
        .body("email", equalTo("noname.user@example.test"));

    // 6. Callback where email already belongs to an existing account -> NO auto-merge!
    MockZitadelServerResource.seedIdpIntent(
        new MockZitadelServerResource.MockIdpIntent(
            "intent-conflict",
            "intent-tok-conflict-secret",
            null, // Zitadel did not link to existing user
            GOOGLE_IDP_ID,
            "g-sub-other",
            "guser@example.test",
            "guser@example.test", // collides with existing user!
            "Other",
            "Person",
            "Other Person"));

    Response conflictCb =
        given()
            .redirects()
            .follow(false)
            .cookie(ZitadelSessionService.IDP_STATE_COOKIE_NAME, newState)
            .queryParam("state", newState)
            .queryParam("id", "intent-conflict")
            .queryParam("token", "intent-tok-conflict-secret")
            .when()
            .get("/api/auth/idp/callback")
            .then()
            .statusCode(303)
            .header("Location", containsString("/login?authError=account_exists"))
            .extract()
            .response();
    assertNull(conflictCb.getCookie(ZitadelSessionService.SESSION_COOKIE_NAME));

    // 7. Cancelled callback
    given()
        .redirects()
        .follow(false)
        .cookie(ZitadelSessionService.IDP_STATE_COOKIE_NAME, newState)
        .queryParam("state", newState)
        .queryParam("error", "cancelled")
        .when()
        .get("/api/auth/idp/callback")
        .then()
        .statusCode(303)
        .header("Location", containsString("/login?authError=cancelled"));

    assertNoSecretsInText(
        logHandler.joinedLogs(),
        SERVICE_TOKEN,
        "intent-tok-existing-secret",
        "intent-tok-new-secret",
        "intent-tok-conflict-secret");
  }

  @Test
  void csrfGuardBlocksMutatingCookieRequestsWithoutHeaderOrSameOrigin() {
    MockZitadelServerResource.seedUser(
        new MockZitadelServerResource.MockUser(
            "zit-csrf-admin",
            "csrfadmin",
            BOOTSTRAP_ADMIN_EMAIL,
            "AdminPass!123",
            "Csrf",
            "Admin",
            "Csrf Admin",
            null,
            null));

    String sessionCookie =
        given()
            .contentType(ContentType.JSON)
            .body(Map.of("identifier", BOOTSTRAP_ADMIN_EMAIL, "password", "AdminPass!123"))
            .when()
            .post("/api/auth/login")
            .then()
            .statusCode(200)
            .extract()
            .cookie(ZitadelSessionService.SESSION_COOKIE_NAME);

    // Mutating PUT with BAR_SESSION and NO X-Requested-With and NO Origin -> 403
    given()
        .cookie(ZitadelSessionService.SESSION_COOKIE_NAME, sessionCookie)
        .contentType(ContentType.JSON)
        .body(Map.of("barName", "Die Bar", "invoiceDueDays", 14))
        .when()
        .put("/api/settings")
        .then()
        .statusCode(403)
        .body("error.code", equalTo("csrf_rejected"));

    // Mutating PUT with cross-origin Origin -> 403
    given()
        .cookie(ZitadelSessionService.SESSION_COOKIE_NAME, sessionCookie)
        .header("Origin", "https://evil.attacker.test")
        .contentType(ContentType.JSON)
        .body(Map.of("barName", "Die Bar", "invoiceDueDays", 14))
        .when()
        .put("/api/settings")
        .then()
        .statusCode(403)
        .body("error.code", equalTo("csrf_rejected"));

    // Mutating PUT with X-Requested-With: bar-webapp -> allowed (passes CSRF)
    given()
        .cookie(ZitadelSessionService.SESSION_COOKIE_NAME, sessionCookie)
        .header(
            ZitadelSessionHttpAuthenticationMechanism.CSRF_HEADER_NAME,
            ZitadelSessionHttpAuthenticationMechanism.CSRF_HEADER_VALUE)
        .contentType(ContentType.JSON)
        .body(Map.of("barName", "Die Bar", "invoiceDueDays", 14))
        .when()
        .put("/api/settings")
        .then()
        .statusCode(200);

    // Mutating PUT with matching same-origin Origin -> allowed (passes CSRF)
    given()
        .cookie(ZitadelSessionService.SESSION_COOKIE_NAME, sessionCookie)
        .header("Origin", PUBLIC_URL)
        .contentType(ContentType.JSON)
        .body(Map.of("barName", "Die Bar", "invoiceDueDays", 14))
        .when()
        .put("/api/settings")
        .then()
        .statusCode(200);

    // POST /api/auth/login is excluded from CSRF even when stale BAR_SESSION cookie is attached
    given()
        .cookie(ZitadelSessionService.SESSION_COOKIE_NAME, sessionCookie)
        .contentType(ContentType.JSON)
        .body(Map.of("identifier", BOOTSTRAP_ADMIN_EMAIL, "password", "AdminPass!123"))
        .when()
        .post("/api/auth/login")
        .then()
        .statusCode(200);
  }

  @Test
  void loginRateLimiterEnforces20AttemptsPer5MinutesPerIp() {
    for (int i = 0; i < 20; i++) {
      given()
          .contentType(ContentType.JSON)
          .body(Map.of("identifier", "rate@example.test", "password", "WrongPass!123"))
          .when()
          .post("/api/auth/login")
          .then()
          .statusCode(401);
    }

    given()
        .contentType(ContentType.JSON)
        .body(Map.of("identifier", "rate@example.test", "password", "WrongPass!123"))
        .when()
        .post("/api/auth/login")
        .then()
        .statusCode(429)
        .body("error.code", equalTo("rate_limited"));
  }

  @Test
  void unitTestsCover30sValidationCacheExpiryWebsocketAuthAndSsrfUrlChecks() {
    // 1. Issuer & redirect URL strict HTTPS validation (allowing localhost/127.0.0.1 for tests)
    assertNotNull(HttpZitadelSessionClient.validateIssuerUri("https://auth.example.com/"));
    assertNotNull(HttpZitadelSessionClient.validateIssuerUri("http://localhost:8080"));
    assertNotNull(HttpZitadelSessionClient.validateIssuerUri("http://127.0.0.1:9000"));
    assertThrows(
        AppException.class,
        () -> HttpZitadelSessionClient.validateIssuerUri("http://evil.example.com"));
    assertThrows(
        AppException.class,
        () -> HttpZitadelSessionClient.validateIssuerUri("https://user:pass@auth.example.com"));
    assertThrows(
        AppException.class,
        () -> HttpZitadelSessionClient.validateRedirectUri("javascript:alert(1)"));
    assertThrows(
        AppException.class,
        () -> HttpZitadelSessionClient.validateRedirectUri("http://remote-idp.example.com/login"));

    // 2. 30-second cache TTL + eviction + 5-min rate limit window with controllable Clock
    MutableClock clock = new MutableClock(Instant.parse("2026-12-20T00:00:00Z"));
    AtomicInteger validateCount = new AtomicInteger();
    AppConfig fakeConfig = fakeConfig("zitadel");

    ZitadelSessionClient fakeClient =
        new ZitadelSessionClient() {
          @Override
          public SessionCredentials createPasswordSession(
              String loginName, String password, int lifetimeSeconds) {
            throw AppException.unauthorized("invalid_credentials", "nope");
          }

          @Override
          public SessionCredentials createIdpSession(
              String userId, String idpIntentId, String idpIntentToken, int lifetimeSeconds) {
            return new SessionCredentials("s1", "t1");
          }

          @Override
          public Optional<ValidatedSession> validateSession(String sessionId, String sessionToken) {
            validateCount.incrementAndGet();
            return Optional.of(
                new ValidatedSession(
                    sessionId,
                    "zit-cache-u1",
                    "u1@example.test",
                    "U1",
                    clock.instant().plusSeconds(3600)));
          }

          @Override
          public void terminateSession(String sessionId, String sessionToken) {}

          @Override
          public ZitadelUserProfile getUser(String userId) {
            return new ZitadelUserProfile(
                userId, "cacheuser", "Cache", "User", "Cache User", "u1@example.test");
          }

          @Override
          public Optional<String> findLoginNameByEmail(String email) {
            return Optional.empty();
          }

          @Override
          public WebAuthnChallenge createWebAuthnSession(
              String loginName, String domain, int lifetimeSeconds) {
            throw new UnsupportedOperationException();
          }

          @Override
          public String checkWebAuthnSession(
              String sessionId, Map<String, Object> assertion, int lifetimeSeconds) {
            throw new UnsupportedOperationException();
          }

          @Override
          public PasskeyRegistrationStart startPasskeyRegistration(String userId, String domain) {
            throw new UnsupportedOperationException();
          }

          @Override
          public void verifyPasskeyRegistration(
              String userId, String passkeyId, Map<String, Object> credential, String name) {
            throw new UnsupportedOperationException();
          }

          @Override
          public List<PasskeyInfo> listPasskeys(String userId) {
            return List.of();
          }

          @Override
          public void removePasskey(String userId, String passkeyId) {
            throw new UnsupportedOperationException();
          }

          @Override
          public String createHumanUser(CreateHumanUserCommand command) {
            return "zit-cache-u1";
          }

          @Override
          public IdpIntentStartResult startIdpIntent(
              String idpId, String successUrl, String failureUrl) {
            return new IdpIntentStartResult("https://idp.example.test/auth");
          }

          @Override
          public IdpIntentDetails retrieveIdpIntent(String idpIntentId, String idpIntentToken) {
            return new IdpIntentDetails(
                "zit-cache-u1",
                new IdpLink(GOOGLE_IDP_ID, "g1", "u1@example.test"),
                "u1@example.test",
                "Cache",
                "User",
                "Cache User");
          }
        };

    ZitadelSessionService svc =
        new ZitadelSessionService(fakeConfig, fakeClient, userService, clock);
    String cookie = "sessCache1.tokenSecretXYZ";

    Optional<ZitadelSessionService.AuthenticatedSession> first =
        svc.authenticateSessionCookie(cookie);
    assertTrue(first.isPresent());
    assertEquals(1, validateCount.get());

    clock.advance(Duration.ofSeconds(29));
    assertTrue(svc.authenticateSessionCookie(cookie).isPresent());
    assertEquals(1, validateCount.get(), "Should still be cached at 29s");

    clock.advance(Duration.ofSeconds(2));
    assertTrue(svc.authenticateSessionCookie(cookie).isPresent());
    assertEquals(2, validateCount.get(), "Should re-validate after 30s TTL");

    svc.logout(cookie);
    assertTrue(svc.authenticateSessionCookie(cookie).isPresent());
    assertEquals(3, validateCount.get(), "Logout must evict cached entry immediately");

    // 3. Mechanism authenticates WebSocket /ws/devices upgrade with BAR_SESSION cookie
    ZitadelSessionHttpAuthenticationMechanism mechanism =
        new ZitadelSessionHttpAuthenticationMechanism(fakeConfig, svc);
    RoutingContext wsCtx =
        mockRoutingContext(HttpMethod.GET, "/ws/devices", cookie, Map.of("Origin", PUBLIC_URL));
    SecurityIdentity wsIdentity = mechanism.authenticate(wsCtx, null).await().indefinitely();
    assertNotNull(wsIdentity);
    assertFalse(wsIdentity.isAnonymous());
    assertEquals(
        first.get().user().id,
        wsIdentity.<Long>getAttribute(LocalRoleIdentityAugmentor.ATTR_APP_USER_ID));

    // Mechanism returns null in dev mode (leaving DevHttpAuthenticationMechanism intact)
    ZitadelSessionHttpAuthenticationMechanism devModeMechanism =
        new ZitadelSessionHttpAuthenticationMechanism(fakeConfig("dev"), svc);
    assertNull(devModeMechanism.authenticate(wsCtx, null).await().indefinitely());
    assertNull(devModeMechanism.getChallenge(wsCtx).await().indefinitely());

    // Mechanism returns 401 challenge in zitadel mode
    assertEquals(401, mechanism.getChallenge(wsCtx).await().indefinitely().status);
  }

  private static AppConfig fakeConfig(String mode) {
    AppConfig.Auth auth =
        (AppConfig.Auth)
            Proxy.newProxyInstance(
                AppConfig.Auth.class.getClassLoader(),
                new Class<?>[] {AppConfig.Auth.class},
                (proxy, method, args) ->
                    switch (method.getName()) {
                      case "mode" -> mode;
                      case "zitadelIssuer" -> Optional.of("https://auth.example.test");
                      case "zitadelClientId" -> Optional.empty();
                      case "zitadelScope" -> "openid profile email";
                      case "bootstrapAdminEmail" -> Optional.empty();
                      case "zitadelServiceToken" -> Optional.of(SERVICE_TOKEN);
                      case "zitadelOrgId" -> Optional.of(ORG_ID);
                      case "zitadelGoogleIdpId" -> Optional.of(GOOGLE_IDP_ID);
                      case "publicUrl" -> Optional.of(PUBLIC_URL);
                      case "sessionLifetimeSeconds" -> 604800;
                      default -> throw new UnsupportedOperationException(method.getName());
                    });
    return (AppConfig)
        Proxy.newProxyInstance(
            AppConfig.class.getClassLoader(),
            new Class<?>[] {AppConfig.class},
            (proxy, method, args) -> "auth".equals(method.getName()) ? auth : null);
  }

  private static RoutingContext mockRoutingContext(
      HttpMethod method, String path, String sessionCookie, Map<String, String> headers) {
    Cookie cookieObj =
        sessionCookie == null
            ? null
            : Cookie.cookie(ZitadelSessionService.SESSION_COOKIE_NAME, sessionCookie);
    HttpServerRequest request =
        (HttpServerRequest)
            Proxy.newProxyInstance(
                HttpServerRequest.class.getClassLoader(),
                new Class<?>[] {HttpServerRequest.class},
                (proxy, m, args) ->
                    switch (m.getName()) {
                      case "method" -> method;
                      case "path" -> path;
                      case "getCookie" ->
                          ZitadelSessionService.SESSION_COOKIE_NAME.equals(args[0])
                              ? cookieObj
                              : null;
                      case "getHeader" -> args[0] instanceof String name ? headers.get(name) : null;
                      case "scheme" -> "https";
                      case "host" -> "bar.example.test";
                      default -> null;
                    });
    HttpServerResponse response =
        (HttpServerResponse)
            Proxy.newProxyInstance(
                HttpServerResponse.class.getClassLoader(),
                new Class<?>[] {HttpServerResponse.class},
                (proxy, m, args) ->
                    switch (m.getName()) {
                      case "ended" -> false;
                      case "setStatusCode", "putHeader" -> proxy;
                      default -> null;
                    });
    return (RoutingContext)
        Proxy.newProxyInstance(
            RoutingContext.class.getClassLoader(),
            new Class<?>[] {RoutingContext.class},
            (proxy, m, args) ->
                switch (m.getName()) {
                  case "normalizedPath" -> path;
                  case "request" -> request;
                  case "response" -> response;
                  default -> null;
                });
  }

  private static final class MutableClock extends Clock {
    private Instant now;

    MutableClock(Instant initial) {
      this.now = initial;
    }

    void advance(Duration delta) {
      this.now = this.now.plus(delta);
    }

    @Override
    public java.time.ZoneId getZone() {
      return ZoneOffset.UTC;
    }

    @Override
    public Clock withZone(java.time.ZoneId zone) {
      return this;
    }

    @Override
    public Instant instant() {
      return now;
    }
  }
}
