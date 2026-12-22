package bar.app.security;

import bar.app.common.AppConfig;
import bar.app.common.AppException;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.ws.rs.core.Response;
import java.io.IOException;
import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.format.DateTimeParseException;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.regex.Pattern;
import org.jboss.logging.Logger;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@ApplicationScoped
public class HttpZitadelSessionClient implements ZitadelSessionClient {

  private static final String WEBAUTHN_BEGIN_LOGIN_FAILED_ID = "WEBAU-4G8sw";
  private static final java.util.regex.Pattern PASSWORD_POLICY_MESSAGE =
      java.util.regex.Pattern.compile("^Password (must|is too short)");
  private static final String WEAK_PASSWORD_PREFIX =
      "Das Passwort erfüllt die Anforderungen nicht.";
  private static final Logger LOG = Logger.getLogger(HttpZitadelSessionClient.class);
  private static final Duration HTTP_TIMEOUT = Duration.ofSeconds(10);
  private static final Pattern SAFE_ID_PATTERN = Pattern.compile("^[a-zA-Z0-9_-]{1,128}$");
  private static final int GRPC_ALREADY_EXISTS = 6;

  private final AppConfig appConfig;
  private final ObjectMapper objectMapper;
  private final Clock clock;
  private final HttpClient httpClient;

  @Inject
  public HttpZitadelSessionClient(AppConfig appConfig, ObjectMapper objectMapper) {
    this(appConfig, objectMapper, Clock.systemUTC());
  }

  HttpZitadelSessionClient(AppConfig appConfig, ObjectMapper objectMapper, Clock clock) {
    this.appConfig = appConfig;
    this.objectMapper = objectMapper;
    this.clock = clock;
    this.httpClient =
        HttpClient.newBuilder()
            .connectTimeout(HTTP_TIMEOUT)
            .followRedirects(HttpClient.Redirect.NEVER)
            .build();
  }

  @Override
  public SessionCredentials createPasswordSession(
      String loginName, String password, int lifetimeSeconds) {
    Map<String, Object> checks = new LinkedHashMap<>();
    checks.put("user", Map.of("loginName", loginName));
    checks.put("password", Map.of("password", password));

    Map<String, Object> payload = new LinkedHashMap<>();
    payload.put("checks", checks);
    payload.put("lifetime", lifetimeSeconds + "s");

    HttpResponse<String> response = sendJson("POST", "/v2/sessions", payload, "create_pw_session");
    int status = response.statusCode();
    if (status == 400 || status == 401 || status == 404) {
      LOG.debugf("component=zitadel_client op=create_pw_session status=rejected http=%d", status);
      throw AppException.unauthorized(
          "invalid_credentials", "E-Mail/Benutzername oder Passwort ungültig");
    }
    if (status < 200 || status >= 300) {
      LOG.warnf(
          "component=zitadel_client op=create_pw_session status=upstream_err http=%d", status);
      throw upstreamUnavailable();
    }
    return parseSessionCredentials(response.body(), "create_pw_session");
  }

  @Override
  public SessionCredentials createIdpSession(
      String userId, String idpIntentId, String idpIntentToken, int lifetimeSeconds) {
    String safeUserId = validateSafeId(userId, "userId");
    String safeIntentId = validateSafeId(idpIntentId, "idpIntentId");

    Map<String, Object> checks = new LinkedHashMap<>();
    checks.put("user", Map.of("userId", safeUserId));
    checks.put("idpIntent", Map.of("idpIntentId", safeIntentId, "idpIntentToken", idpIntentToken));

    Map<String, Object> payload = new LinkedHashMap<>();
    payload.put("checks", checks);
    payload.put("lifetime", lifetimeSeconds + "s");

    HttpResponse<String> response = sendJson("POST", "/v2/sessions", payload, "create_idp_session");
    int status = response.statusCode();
    if (status >= 400 && status < 500) {
      LOG.warnf("component=zitadel_client op=create_idp_session status=rejected http=%d", status);
      throw AppException.unauthorized(
          "idp_failed", "Anmeldung über den externen Anbieter fehlgeschlagen");
    }
    if (status < 200 || status >= 300) {
      LOG.warnf(
          "component=zitadel_client op=create_idp_session status=upstream_err http=%d", status);
      throw upstreamUnavailable();
    }
    return parseSessionCredentials(response.body(), "create_idp_session");
  }

  @Override
  public Optional<ValidatedSession> validateSession(String sessionId, String sessionToken) {
    if (!isSafeId(sessionId) || sessionToken == null || sessionToken.isBlank()) {
      return Optional.empty();
    }
    String encodedToken = URLEncoder.encode(sessionToken, StandardCharsets.UTF_8);
    String pathAndQuery = "/v2/sessions/" + sessionId + "?sessionToken=" + encodedToken;

    HttpResponse<String> response;
    try {
      response = sendGet(pathAndQuery, "validate_session");
    } catch (AppException e) {
      LOG.warnf("component=zitadel_client op=validate_session status=error code=%s", e.code());
      return Optional.empty();
    }

    int status = response.statusCode();
    if (status == 400 || status == 401 || status == 403 || status == 404) {
      return Optional.empty();
    }
    if (status < 200 || status >= 300) {
      LOG.warnf("component=zitadel_client op=validate_session status=upstream_err http=%d", status);
      return Optional.empty();
    }

    JsonNode root = parseJsonOrNull(response.body());
    if (root == null || !root.isObject()) {
      return Optional.empty();
    }
    JsonNode session =
        root.has("session") && root.get("session").isObject() ? root.get("session") : root;

    String returnedId = readOptionalString(session, "id");
    if (returnedId != null && !returnedId.equals(sessionId)) {
      LOG.warn("component=zitadel_client op=validate_session status=id_mismatch");
      return Optional.empty();
    }

    Instant expiresAt = parseInstant(readOptionalString(session, "expirationDate"));
    if (expiresAt == null || !expiresAt.isAfter(clock.instant())) {
      return Optional.empty();
    }

    JsonNode factors = session.path("factors");
    if (!factors.isObject()) {
      return Optional.empty();
    }
    JsonNode userFactor = factors.path("user");
    String userId = readOptionalString(userFactor, "id");
    if (userId == null || !isSafeId(userId)) {
      return Optional.empty();
    }

    if (!hasVerifiedStrongFactor(factors)) {
      LOG.debug("component=zitadel_client op=validate_session status=missing_strong_factor");
      return Optional.empty();
    }

    String loginName = readOptionalString(userFactor, "loginName");
    String displayName = readOptionalString(userFactor, "displayName");
    return Optional.of(new ValidatedSession(sessionId, userId, loginName, displayName, expiresAt));
  }

  @Override
  public void terminateSession(String sessionId, String sessionToken) {
    if (!isSafeId(sessionId) || sessionToken == null || sessionToken.isBlank()) {
      return;
    }
    try {
      HttpResponse<String> response =
          sendJson(
              "DELETE",
              "/v2/sessions/" + sessionId,
              Map.of("sessionToken", sessionToken),
              "terminate_session");
      int status = response.statusCode();
      if (status >= 500 || (status >= 400 && status != 404)) {
        LOG.warnf("component=zitadel_client op=terminate_session status=non_2xx http=%d", status);
      }
    } catch (AppException e) {
      LOG.warnf("component=zitadel_client op=terminate_session status=failed code=%s", e.code());
    }
  }

  @Override
  public Optional<String> findLoginNameByEmail(String email) {
    Map<String, Object> emailQuery =
        Map.of("emailAddress", email, "method", "TEXT_QUERY_METHOD_EQUALS_IGNORE_CASE");
    Map<String, Object> body =
        Map.of(
            "query", Map.of("limit", 2),
            "queries", List.of(Map.of("emailQuery", emailQuery)));
    HttpResponse<String> response = sendJson("POST", "/v2/users", body, "search_user_by_email");
    int status = response.statusCode();
    if (status < 200 || status >= 300) {
      LOG.warnf(
          "component=zitadel_client op=search_user_by_email status=upstream_err http=%d", status);
      throw upstreamUnavailable();
    }
    JsonNode result = parseJsonOrThrow(response.body(), "search_user_by_email").path("result");
    if (!result.isArray() || result.size() != 1) {
      LOG.infof(
          "component=zitadel_client op=search_user_by_email status=no_unique_match matches=%d",
          result.isArray() ? result.size() : 0);
      return Optional.empty();
    }
    JsonNode user = result.get(0);
    String loginName = readOptionalString(user, "preferredLoginName");
    if (loginName == null) {
      loginName = readOptionalString(user, "username");
    }
    return Optional.ofNullable(loginName);
  }

  @Override
  public ZitadelUserProfile getUser(String userId) {
    String safeUserId = validateSafeId(userId, "userId");
    HttpResponse<String> response = sendGet("/v2/users/" + safeUserId, "get_user");
    int status = response.statusCode();
    if (status == 404) {
      throw AppException.notFound("user_not_found", "Benutzer nicht gefunden");
    }
    if (status < 200 || status >= 300) {
      LOG.warnf("component=zitadel_client op=get_user status=upstream_err http=%d", status);
      throw upstreamUnavailable();
    }
    JsonNode root = parseJsonOrThrow(response.body(), "get_user");
    JsonNode userNode = root.has("user") && root.get("user").isObject() ? root.get("user") : root;

    String resolvedUserId = readOptionalString(userNode, "userId");
    if (resolvedUserId == null) {
      resolvedUserId = safeUserId;
    }
    String username = readOptionalString(userNode, "username");
    if (username == null) {
      username = readOptionalString(userNode, "preferredLoginName");
    }
    JsonNode human = userNode.path("human");
    JsonNode profile = human.path("profile");
    String givenName = readOptionalString(profile, "givenName");
    String familyName = readOptionalString(profile, "familyName");
    String displayName = readOptionalString(profile, "displayName");
    String email = readOptionalString(human.path("email"), "email");

    return new ZitadelUserProfile(
        resolvedUserId, username, givenName, familyName, displayName, email);
  }

  @Override
  public String createHumanUser(CreateHumanUserCommand command) {
    Map<String, Object> payload = new LinkedHashMap<>();
    Optional<String> orgIdOpt = appConfig.auth().zitadelOrgId();
    if (orgIdOpt != null && orgIdOpt.isPresent() && !orgIdOpt.get().isBlank()) {
      payload.put("organization", Map.of("orgId", orgIdOpt.get().trim()));
    }

    Map<String, Object> profile = new LinkedHashMap<>();
    profile.put("givenName", command.givenName());
    profile.put("familyName", command.familyName());
    profile.put("displayName", command.displayName());
    payload.put("profile", profile);

    Map<String, Object> email = new LinkedHashMap<>();
    email.put("email", command.email());
    email.put("isVerified", true);
    payload.put("email", email);

    if (command.password() != null && command.password().isPresent()) {
      Map<String, Object> pw = new LinkedHashMap<>();
      pw.put("password", command.password().get());
      pw.put("changeRequired", false);
      payload.put("password", pw);
    }

    if (command.idpLink() != null && command.idpLink().isPresent()) {
      IdpLink link = command.idpLink().get();
      Map<String, Object> linkMap = new LinkedHashMap<>();
      linkMap.put("idpId", link.idpId());
      linkMap.put("userId", link.userId());
      linkMap.put("userName", link.userName());
      payload.put("idpLinks", List.of(linkMap));
    }

    HttpResponse<String> response =
        sendJson("POST", "/v2/users/human", payload, "create_human_user");
    int status = response.statusCode();
    if (isAlreadyExistsError(status, response.body())) {
      LOG.debugf("component=zitadel_client op=create_human_user status=conflict http=%d", status);
      throw AppException.conflict(
          "account_exists", "Ein Konto mit dieser E-Mail existiert bereits");
    }
    if (status >= 400 && status < 500 && isPasswordPolicyError(response.body())) {
      LOG.infof(
          "component=zitadel_client op=create_human_user status=weak_password http=%d", status);
      throw AppException.badRequest("weak_password", passwordPolicyMessage());
    }
    if (status >= 400 && status < 500) {
      LOG.warnf("component=zitadel_client op=create_human_user status=rejected http=%d", status);
      throw AppException.badRequest(
          "registration_failed", "Registrierung fehlgeschlagen. Bitte Eingaben prüfen.");
    }
    if (status < 200 || status >= 300) {
      LOG.warnf(
          "component=zitadel_client op=create_human_user status=upstream_err http=%d", status);
      throw upstreamUnavailable();
    }

    JsonNode root = parseJsonOrThrow(response.body(), "create_human_user");
    String userId = readOptionalString(root, "userId");
    if (userId == null) {
      userId = readOptionalString(root, "id");
    }
    if (userId == null || !isSafeId(userId)) {
      LOG.warn("component=zitadel_client op=create_human_user status=invalid_response_user_id");
      throw upstreamUnavailable();
    }
    return userId;
  }

  @Override
  public IdpIntentStartResult startIdpIntent(String idpId, String successUrl, String failureUrl) {
    String safeIdpId = validateSafeId(idpId, "idpId");
    Map<String, Object> payload = new LinkedHashMap<>();
    payload.put("idpId", safeIdpId);
    payload.put("urls", Map.of("successUrl", successUrl, "failureUrl", failureUrl));

    HttpResponse<String> response =
        sendJson("POST", "/v2/idp_intents", payload, "start_idp_intent");
    int status = response.statusCode();
    if (status < 200 || status >= 300) {
      LOG.warnf("component=zitadel_client op=start_idp_intent status=upstream_err http=%d", status);
      throw upstreamUnavailable();
    }

    JsonNode root = parseJsonOrThrow(response.body(), "start_idp_intent");
    String authUrl = readOptionalString(root, "authUrl");
    URI validated = validateRedirectUri(authUrl);
    return new IdpIntentStartResult(validated.toString());
  }

  @Override
  public IdpIntentDetails retrieveIdpIntent(String idpIntentId, String idpIntentToken) {
    String safeIntentId = validateSafeId(idpIntentId, "idpIntentId");
    if (idpIntentToken == null || idpIntentToken.isBlank()) {
      throw AppException.unauthorized(
          "idp_failed", "Externe Anmeldung konnte nicht verifiziert werden");
    }
    HttpResponse<String> response =
        sendJson(
            "POST",
            "/v2/idp_intents/" + safeIntentId,
            Map.of("idpIntentToken", idpIntentToken),
            "retrieve_idp_intent");
    int status = response.statusCode();
    if (status >= 400 && status < 500) {
      LOG.warnf("component=zitadel_client op=retrieve_idp_intent status=rejected http=%d", status);
      throw AppException.unauthorized(
          "idp_failed", "Externe Anmeldung konnte nicht verifiziert werden");
    }
    if (status < 200 || status >= 300) {
      LOG.warnf(
          "component=zitadel_client op=retrieve_idp_intent status=upstream_err http=%d", status);
      throw upstreamUnavailable();
    }

    JsonNode root = parseJsonOrThrow(response.body(), "retrieve_idp_intent");
    String userId = readOptionalString(root, "userId");
    if (userId != null && !isSafeId(userId)) {
      throw AppException.unauthorized(
          "idp_failed", "Externe Anmeldung lieferte eine ungültige Benutzer-ID");
    }

    JsonNode idpInfo = root.path("idpInformation");
    String idpId = readOptionalString(idpInfo, "idpId");
    String idpUserId = readOptionalString(idpInfo, "userId");
    String idpUserName = readOptionalString(idpInfo, "userName");
    IdpLink idpLink =
        (idpId != null && idpUserId != null)
            ? new IdpLink(idpId, idpUserId, idpUserName != null ? idpUserName : "")
            : null;

    JsonNode addHuman = root.path("addHumanUser");
    JsonNode addProfile = addHuman.path("profile");
    JsonNode rawInfo = idpInfo.path("rawInformation");

    String email =
        firstNonBlank(
            readOptionalString(addHuman.path("email"), "email"),
            readOptionalString(rawInfo, "email"),
            idpUserName != null && idpUserName.contains("@") ? idpUserName : null);
    String givenName =
        firstNonBlank(
            readOptionalString(addProfile, "givenName"),
            readOptionalString(rawInfo, "given_name"),
            readOptionalString(rawInfo, "givenName"));
    String familyName =
        firstNonBlank(
            readOptionalString(addProfile, "familyName"),
            readOptionalString(rawInfo, "family_name"),
            readOptionalString(rawInfo, "familyName"));
    String displayName =
        firstNonBlank(
            readOptionalString(addProfile, "displayName"),
            readOptionalString(rawInfo, "name"),
            readOptionalString(rawInfo, "displayName"));

    return new IdpIntentDetails(userId, idpLink, email, givenName, familyName, displayName);
  }

  @Override
  public WebAuthnChallenge createWebAuthnSession(
      String loginName, String domain, int lifetimeSeconds) {
    Map<String, Object> payload = new LinkedHashMap<>();
    payload.put("checks", Map.of("user", Map.of("loginName", loginName)));
    payload.put(
        "challenges",
        Map.of(
            "webAuthN",
            Map.of(
                "domain",
                domain,
                "userVerificationRequirement",
                "USER_VERIFICATION_REQUIREMENT_REQUIRED")));
    payload.put("lifetime", lifetimeSeconds + "s");

    HttpResponse<String> response =
        sendJson("POST", "/v2/sessions", payload, "create_webauthn_session");
    int status = response.statusCode();
    if (status >= 400 && status < 500) {
      LOG.infof(
          "component=zitadel_client op=create_webauthn_session status=rejected http=%d", status);
      throw passkeyStartFailed();
    }
    if (status >= 500 && hasErrorId(response.body(), WEBAUTHN_BEGIN_LOGIN_FAILED_ID)) {
      // Zitadel reports "user has no passkey" as an internal error; treat it like an unknown
      // user so the answer does not reveal which accounts exist.
      LOG.infof(
          "component=zitadel_client op=create_webauthn_session status=no_credentials http=%d",
          status);
      throw passkeyStartFailed();
    }
    if (status < 200 || status >= 300) {
      LOG.warnf(
          "component=zitadel_client op=create_webauthn_session status=upstream_err http=%d",
          status);
      throw upstreamUnavailable();
    }
    SessionCredentials creds = parseSessionCredentials(response.body(), "create_webauthn_session");
    JsonNode publicKey =
        parseJsonOrThrow(response.body(), "create_webauthn_session")
            .path("challenges")
            .path("webAuthN")
            .path("publicKeyCredentialRequestOptions")
            .path("publicKey");
    if (!publicKey.isObject() || readOptionalString(publicKey, "challenge") == null) {
      LOG.warn("component=zitadel_client op=create_webauthn_session status=missing_challenge");
      terminateSession(creds.sessionId(), creds.sessionToken());
      throw upstreamUnavailable();
    }
    return new WebAuthnChallenge(creds, publicKey);
  }

  @Override
  public String checkWebAuthnSession(
      String sessionId, Map<String, Object> assertion, int lifetimeSeconds) {
    String safeSessionId = validateSafeId(sessionId, "sessionId");
    Map<String, Object> payload = new LinkedHashMap<>();
    payload.put("checks", Map.of("webAuthN", Map.of("credentialAssertionData", assertion)));
    payload.put("lifetime", lifetimeSeconds + "s");

    HttpResponse<String> response =
        sendJson("PATCH", "/v2/sessions/" + safeSessionId, payload, "check_webauthn_session");
    int status = response.statusCode();
    if (status >= 400 && status < 500) {
      LOG.infof(
          "component=zitadel_client op=check_webauthn_session status=rejected http=%d", status);
      throw passkeyFailed();
    }
    if (status < 200 || status >= 300) {
      LOG.warnf(
          "component=zitadel_client op=check_webauthn_session status=upstream_err http=%d", status);
      throw upstreamUnavailable();
    }
    String token =
        readOptionalString(
            parseJsonOrThrow(response.body(), "check_webauthn_session"), "sessionToken");
    if (token == null) {
      LOG.warn("component=zitadel_client op=check_webauthn_session status=missing_token");
      throw upstreamUnavailable();
    }
    return token;
  }

  @Override
  public PasskeyRegistrationStart startPasskeyRegistration(String userId, String domain) {
    String safeUserId = validateSafeId(userId, "userId");
    Map<String, Object> payload = new LinkedHashMap<>();
    payload.put("domain", domain);
    payload.put("authenticator", "PASSKEY_AUTHENTICATOR_UNSPECIFIED");

    HttpResponse<String> response =
        sendJson("POST", "/v2/users/" + safeUserId + "/passkeys", payload, "register_passkey");
    int status = response.statusCode();
    if (status >= 400 && status < 500) {
      LOG.warnf("component=zitadel_client op=register_passkey status=rejected http=%d", status);
      throw passkeyRegistrationFailed();
    }
    if (status < 200 || status >= 300) {
      LOG.warnf("component=zitadel_client op=register_passkey status=upstream_err http=%d", status);
      throw upstreamUnavailable();
    }
    JsonNode root = parseJsonOrThrow(response.body(), "register_passkey");
    String passkeyId = readOptionalString(root, "passkeyId");
    JsonNode publicKey = root.path("publicKeyCredentialCreationOptions").path("publicKey");
    if (!isSafeId(passkeyId)
        || !publicKey.isObject()
        || readOptionalString(publicKey, "challenge") == null) {
      LOG.warn("component=zitadel_client op=register_passkey status=invalid_response");
      throw upstreamUnavailable();
    }
    return new PasskeyRegistrationStart(passkeyId, publicKey);
  }

  @Override
  public void verifyPasskeyRegistration(
      String userId, String passkeyId, Map<String, Object> credential, String name) {
    String path =
        "/v2/users/"
            + validateSafeId(userId, "userId")
            + "/passkeys/"
            + validateSafeId(passkeyId, "passkeyId");
    Map<String, Object> payload = new LinkedHashMap<>();
    payload.put("publicKeyCredential", credential);
    payload.put("passkeyName", name);

    HttpResponse<String> response = sendJson("POST", path, payload, "verify_passkey");
    int status = response.statusCode();
    if (status >= 400 && status < 500) {
      LOG.warnf("component=zitadel_client op=verify_passkey status=rejected http=%d", status);
      throw passkeyRegistrationFailed();
    }
    if (status < 200 || status >= 300) {
      LOG.warnf("component=zitadel_client op=verify_passkey status=upstream_err http=%d", status);
      throw upstreamUnavailable();
    }
  }

  @Override
  public List<PasskeyInfo> listPasskeys(String userId) {
    String safeUserId = validateSafeId(userId, "userId");
    HttpResponse<String> response =
        sendJson(
            "POST", "/v2/users/" + safeUserId + "/passkeys/_search", Map.of(), "list_passkeys");
    int status = response.statusCode();
    if (status < 200 || status >= 300) {
      LOG.warnf("component=zitadel_client op=list_passkeys status=upstream_err http=%d", status);
      throw upstreamUnavailable();
    }
    JsonNode result = parseJsonOrThrow(response.body(), "list_passkeys").path("result");
    if (!result.isArray()) {
      return List.of();
    }
    List<PasskeyInfo> passkeys = new java.util.ArrayList<>();
    for (JsonNode node : result) {
      String id = readOptionalString(node, "id");
      if (!isSafeId(id)) {
        continue;
      }
      String name = readOptionalString(node, "name");
      boolean ready = "AUTH_FACTOR_STATE_READY".equals(readOptionalString(node, "state"));
      passkeys.add(new PasskeyInfo(id, name, ready));
    }
    return passkeys;
  }

  @Override
  public void removePasskey(String userId, String passkeyId) {
    String path =
        "/v2/users/"
            + validateSafeId(userId, "userId")
            + "/passkeys/"
            + validateSafeId(passkeyId, "passkeyId");
    HttpResponse<String> response = sendJson("DELETE", path, Map.of(), "remove_passkey");
    int status = response.statusCode();
    if (status == 404) {
      throw AppException.notFound("passkey_not_found", "Passkey nicht gefunden");
    }
    if (status >= 400 && status < 500) {
      LOG.warnf("component=zitadel_client op=remove_passkey status=rejected http=%d", status);
      throw AppException.badRequest(
          "passkey_remove_failed", "Passkey konnte nicht entfernt werden");
    }
    if (status < 200 || status >= 300) {
      LOG.warnf("component=zitadel_client op=remove_passkey status=upstream_err http=%d", status);
      throw upstreamUnavailable();
    }
  }

  private SessionCredentials parseSessionCredentials(String body, String op) {
    JsonNode root = parseJsonOrThrow(body, op);
    String sessionId = readOptionalString(root, "sessionId");
    String sessionToken = readOptionalString(root, "sessionToken");
    if (sessionId == null || !isSafeId(sessionId) || sessionToken == null) {
      LOG.warnf("component=zitadel_client op=%s status=invalid_session_response", op);
      throw upstreamUnavailable();
    }
    return new SessionCredentials(sessionId, sessionToken);
  }

  private HttpResponse<String> sendGet(String pathAndQuery, String op) {
    URI target = buildTargetUri(pathAndQuery);
    String serviceToken = requireServiceToken();
    HttpRequest request =
        HttpRequest.newBuilder(target)
            .timeout(HTTP_TIMEOUT)
            .header("Authorization", "Bearer " + serviceToken)
            .header("Accept", "application/json")
            .GET()
            .build();
    return execute(request, op);
  }

  private HttpResponse<String> sendJson(
      String method, String path, Map<String, Object> body, String op) {
    URI target = buildTargetUri(path);
    String serviceToken = requireServiceToken();
    final String json;
    try {
      json = objectMapper.writeValueAsString(body);
    } catch (JacksonException e) {
      LOG.errorf("component=zitadel_client op=%s status=serialize_failed", op);
      throw AppException.internalError("serialize_error", "Interner Serialisierungsfehler", e);
    }

    HttpRequest request =
        HttpRequest.newBuilder(target)
            .timeout(HTTP_TIMEOUT)
            .header("Authorization", "Bearer " + serviceToken)
            .header("Accept", "application/json")
            .header("Content-Type", "application/json")
            .method(method, HttpRequest.BodyPublishers.ofString(json, StandardCharsets.UTF_8))
            .build();
    return execute(request, op);
  }

  private HttpResponse<String> execute(HttpRequest request, String op) {
    try {
      return httpClient.send(request, HttpResponse.BodyHandlers.ofString(StandardCharsets.UTF_8));
    } catch (InterruptedException e) {
      Thread.currentThread().interrupt();
      LOG.warnf("component=zitadel_client op=%s status=interrupted", op);
      throw upstreamUnavailable();
    } catch (IOException e) {
      LOG.warnf(
          "component=zitadel_client op=%s status=io_error err=%s",
          op, e.getClass().getSimpleName());
      throw upstreamUnavailable();
    }
  }

  private URI buildTargetUri(String pathAndQuery) {
    String rawIssuer = appConfig.auth().zitadelIssuer().orElse("");
    URI issuer = validateIssuerUri(rawIssuer);
    String base = issuer.toString();
    while (base.endsWith("/")) {
      base = base.substring(0, base.length() - 1);
    }
    return URI.create(base + pathAndQuery);
  }

  private String requireServiceToken() {
    String token = appConfig.auth().zitadelServiceToken().orElse("").trim();
    if (token.isEmpty() || containsControlChars(token)) {
      throw new AppException(
          Response.Status.SERVICE_UNAVAILABLE,
          "auth_not_configured",
          "Authentifizierungsdienst ist nicht vollständig konfiguriert");
    }
    return token;
  }

  private JsonNode parseJsonOrThrow(String body, String op) {
    JsonNode node = parseJsonOrNull(body);
    if (node == null || !node.isObject()) {
      LOG.warnf("component=zitadel_client op=%s status=invalid_json_response", op);
      throw upstreamUnavailable();
    }
    return node;
  }

  private JsonNode parseJsonOrNull(String body) {
    if (body == null || body.isBlank()) {
      return null;
    }
    try {
      return objectMapper.readTree(body);
    } catch (JacksonException e) {
      return null;
    }
  }

  private boolean isAlreadyExistsError(int httpStatus, String body) {
    if (httpStatus == 409) {
      return true;
    }
    JsonNode root = parseJsonOrNull(body);
    if (root == null || !root.isObject()) {
      return false;
    }
    JsonNode codeNode = root.get("code");
    return codeNode != null
        && codeNode.isIntegralNumber()
        && codeNode.canConvertToInt()
        && codeNode.intValue() == GRPC_ALREADY_EXISTS;
  }

  private static boolean hasVerifiedStrongFactor(JsonNode factors) {
    return parseInstant(readOptionalString(factors.path("password"), "verifiedAt")) != null
        || parseInstant(readOptionalString(factors.path("intent"), "verifiedAt")) != null
        || parseInstant(readOptionalString(factors.path("webAuthN"), "verifiedAt")) != null;
  }

  private static Instant parseInstant(String value) {
    if (value == null || value.isBlank()) {
      return null;
    }
    try {
      return Instant.parse(value.trim());
    } catch (DateTimeParseException e) {
      return null;
    }
  }

  static URI validateIssuerUri(String rawIssuer) {
    if (rawIssuer == null || rawIssuer.isBlank() || containsControlChars(rawIssuer)) {
      throw new AppException(
          Response.Status.SERVICE_UNAVAILABLE,
          "invalid_issuer",
          "Authentifizierungsdienst-URL ist ungültig");
    }
    URI uri = parseStrictHttpUri(rawIssuer.trim(), "invalid_issuer");
    if (uri.getRawQuery() != null || uri.getRawFragment() != null) {
      throw new AppException(
          Response.Status.SERVICE_UNAVAILABLE,
          "invalid_issuer",
          "Authentifizierungsdienst-URL darf keine Query-Parameter enthalten");
    }
    return uri;
  }

  static URI validateRedirectUri(String rawUrl) {
    if (rawUrl == null || rawUrl.isBlank() || containsControlChars(rawUrl)) {
      throw new AppException(
          Response.Status.BAD_GATEWAY,
          "idp_failed",
          "Ungültige Weiterleitungs-URL vom Authentifizierungsdienst");
    }
    return parseStrictHttpUri(rawUrl.trim(), "idp_failed");
  }

  private static URI parseStrictHttpUri(String trimmed, String errorCode) {
    final URI uri;
    try {
      uri = URI.create(trimmed);
    } catch (IllegalArgumentException e) {
      throw new AppException(Response.Status.BAD_GATEWAY, errorCode, "Ungültige URL-Konfiguration");
    }
    String scheme = uri.getScheme();
    String host = uri.getHost();
    if (scheme == null || host == null || host.isBlank() || uri.getRawUserInfo() != null) {
      throw new AppException(Response.Status.BAD_GATEWAY, errorCode, "Ungültige URL-Konfiguration");
    }
    String lowerScheme = scheme.toLowerCase(Locale.ROOT);
    if ("https".equals(lowerScheme)) {
      return uri;
    }
    if ("http".equals(lowerScheme) && isLoopbackHost(host)) {
      return uri;
    }
    throw new AppException(
        Response.Status.BAD_GATEWAY, errorCode, "Unsicheres URL-Schema abgelehnt");
  }

  private static boolean isLoopbackHost(String host) {
    String lower = host.toLowerCase(Locale.ROOT);
    return "localhost".equals(lower) || "127.0.0.1".equals(lower) || "[::1]".equals(lower);
  }

  private static String validateSafeId(String value, String fieldName) {
    if (!isSafeId(value)) {
      throw AppException.badRequest("invalid_" + fieldName, "Ungültige Kennung");
    }
    return value;
  }

  private static boolean isSafeId(String value) {
    return value != null && SAFE_ID_PATTERN.matcher(value).matches();
  }

  private static String readOptionalString(JsonNode node, String field) {
    if (node == null || !node.isObject() || !node.has(field)) {
      return null;
    }
    JsonNode child = node.get(field);
    if (child == null || child.isNull() || !child.isString()) {
      return null;
    }
    String val = child.asString().trim();
    return val.isEmpty() ? null : val;
  }

  private static String firstNonBlank(String... candidates) {
    for (String c : candidates) {
      if (c != null && !c.isBlank()) {
        return c.trim();
      }
    }
    return null;
  }

  private static boolean containsControlChars(String value) {
    for (int i = 0; i < value.length(); i++) {
      char ch = value.charAt(i);
      if (ch < 0x20 || ch == 0x7F) {
        return true;
      }
    }
    return false;
  }

  private static AppException passkeyStartFailed() {
    return AppException.unauthorized(
        "passkey_failed",
        "Anmeldung mit Passkey nicht möglich. Noch keinen Passkey eingerichtet? Melde dich mit"
            + " Passwort an und füge ihn unter Konto hinzu.");
  }

  /** Zitadel's password complexity errors all start like "Password must ..." / "is too short". */
  private boolean isPasswordPolicyError(String body) {
    JsonNode root = parseJsonOrNull(body);
    if (root == null || !root.isObject()) {
      return false;
    }
    for (JsonNode detail : root.path("details")) {
      if (PASSWORD_POLICY_MESSAGE.matcher(detail.path("message").asString("")).find()) {
        return true;
      }
    }
    return PASSWORD_POLICY_MESSAGE.matcher(root.path("message").asString("")).find();
  }

  private boolean hasErrorId(String body, String errorId) {
    JsonNode root = parseJsonOrNull(body);
    if (root == null || !root.isObject()) {
      return false;
    }
    for (JsonNode detail : root.path("details")) {
      if (errorId.equals(detail.path("id").asString(""))) {
        return true;
      }
    }
    return false;
  }

  /** Describes the active password policy in German; falls back to a generic hint. */
  private String passwordPolicyMessage() {
    try {
      HttpResponse<String> response =
          sendGet("/v2/settings/password/complexity", "get_password_policy");
      JsonNode settings = parseJsonOrNull(response.body());
      if (response.statusCode() == 200 && settings != null) {
        String described = describePasswordPolicy(settings.path("settings"));
        if (described != null) {
          return WEAK_PASSWORD_PREFIX + " Es braucht " + described + ".";
        }
      }
      LOG.warnf(
          "component=zitadel_client op=get_password_policy status=unusable http=%d",
          response.statusCode());
    } catch (AppException e) {
      LOG.warnf("component=zitadel_client op=get_password_policy status=failed code=%s", e.code());
    }
    return WEAK_PASSWORD_PREFIX + " Verwende Groß- und Kleinbuchstaben, Zahlen und Sonderzeichen.";
  }

  static String describePasswordPolicy(JsonNode settings) {
    if (settings == null || !settings.isObject()) {
      return null;
    }
    List<String> parts = new java.util.ArrayList<>();
    String minLength = settings.path("minLength").asString("");
    if (minLength.matches("[1-9][0-9]{0,2}")) {
      parts.add("mindestens " + minLength + " Zeichen");
    }
    if (settings.path("requiresUppercase").asBoolean(false)) {
      parts.add("Großbuchstaben");
    }
    if (settings.path("requiresLowercase").asBoolean(false)) {
      parts.add("Kleinbuchstaben");
    }
    if (settings.path("requiresNumber").asBoolean(false)) {
      parts.add("eine Zahl");
    }
    if (settings.path("requiresSymbol").asBoolean(false)) {
      parts.add("ein Sonderzeichen");
    }
    if (parts.isEmpty()) {
      return null;
    }
    if (parts.size() == 1) {
      return parts.get(0);
    }
    return String.join(", ", parts.subList(0, parts.size() - 1))
        + " und "
        + parts.get(parts.size() - 1);
  }

  private static AppException passkeyFailed() {
    return AppException.unauthorized("passkey_failed", "Anmeldung mit Passkey nicht möglich");
  }

  private static AppException passkeyRegistrationFailed() {
    return AppException.badRequest(
        "passkey_registration_failed", "Passkey konnte nicht eingerichtet werden");
  }

  private static AppException upstreamUnavailable() {
    return new AppException(
        Response.Status.SERVICE_UNAVAILABLE,
        "auth_backend_unavailable",
        "Authentifizierungsdienst derzeit nicht erreichbar");
  }
}
