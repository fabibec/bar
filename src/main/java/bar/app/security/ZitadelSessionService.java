package bar.app.security;

import bar.app.common.AppConfig;
import bar.app.common.AppException;
import bar.app.security.ZitadelClaimsExtractor.OidcClaims;
import bar.app.security.ZitadelSessionClient.CreateHumanUserCommand;
import bar.app.security.ZitadelSessionClient.IdpIntentDetails;
import bar.app.security.ZitadelSessionClient.IdpIntentStartResult;
import bar.app.security.ZitadelSessionClient.IdpLink;
import bar.app.security.ZitadelSessionClient.SessionCredentials;
import bar.app.security.ZitadelSessionClient.ValidatedSession;
import bar.app.security.ZitadelSessionClient.WebAuthnChallenge;
import bar.app.security.ZitadelSessionClient.ZitadelUserProfile;
import bar.app.user.entity.AppUser;
import bar.app.user.entity.UserValidation;
import bar.app.user.service.UserService;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.ws.rs.core.Response;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Base64;
import java.util.Deque;
import java.util.HexFormat;
import java.util.Iterator;
import java.util.Locale;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.function.Supplier;
import java.util.regex.Pattern;
import org.jboss.logging.Logger;
import tools.jackson.databind.JsonNode;

@ApplicationScoped
public class ZitadelSessionService {

  public static final String SESSION_COOKIE_NAME = "BAR_SESSION";
  public static final String IDP_STATE_COOKIE_NAME = "BAR_IDP_STATE";
  public static final int IDP_STATE_MAX_AGE_SECONDS = 600;
  public static final String PASSKEY_COOKIE_NAME = "BAR_PASSKEY";
  public static final int PASSKEY_CHALLENGE_MAX_AGE_SECONDS = 300;
  public static final Duration VALIDATION_CACHE_TTL = Duration.ofSeconds(30);
  public static final int RATE_LIMIT_MAX_ATTEMPTS = 20;
  public static final Duration RATE_LIMIT_WINDOW = Duration.ofMinutes(5);

  private static final Logger LOG = Logger.getLogger(ZitadelSessionService.class);
  private static final int MAX_IDENTIFIER_LENGTH = 254;
  private static final int MIN_REGISTER_PASSWORD_LENGTH = 8;
  private static final int MAX_PASSWORD_LENGTH = 128;
  private static final int MAX_NAME_LENGTH = 80;
  private static final int MAX_COOKIE_LENGTH = 4096;
  private static final int MAX_TOKEN_LENGTH = 2048;
  private static final int MAX_CACHE_ENTRIES = 5_000;
  private static final int MAX_RATE_LIMIT_KEYS = 10_000;
  private static final int IDP_STATE_BYTES = 32;

  private static final Pattern SAFE_ID_PATTERN = Pattern.compile("^[a-zA-Z0-9_-]{1,128}$");
  private static final Pattern SAFE_STATE_PATTERN = Pattern.compile("^[A-Za-z0-9_-]{16,128}$");

  private final AppConfig appConfig;
  private final ZitadelSessionClient client;
  private final UserService userService;
  private final Clock clock;
  private final ConcurrentHashMap<String, CachedValidation> validationCache =
      new ConcurrentHashMap<>();
  private final ConcurrentHashMap<String, Deque<Instant>> rateLimitBuckets =
      new ConcurrentHashMap<>();

  public record AuthSessionResult(AppUser user, String cookieValue, int lifetimeSeconds) {
    @Override
    public String toString() {
      return "AuthSessionResult[userId="
          + (user != null ? user.id : null)
          + ", cookie=<redacted>, lifetimeSeconds="
          + lifetimeSeconds
          + "]";
    }
  }

  public record AuthenticatedSession(AppUser user, String sessionId) {}

  /** Browser request options plus the pending-session cookie that must stay server-side. */
  public record PasskeyLoginStart(JsonNode publicKey, String pendingCookieValue) {
    @Override
    public String toString() {
      return "PasskeyLoginStart[pendingCookie=<redacted>]";
    }
  }

  public record IdpStartFlowResult(String authUrl, String state) {
    @Override
    public String toString() {
      return "IdpStartFlowResult[hasAuthUrl="
          + (authUrl != null && !authUrl.isBlank())
          + ", state=<redacted>]";
    }
  }

  public record IdpCallbackResult(
      boolean success, String redirectPath, String sessionCookieValue, int lifetimeSeconds) {
    static IdpCallbackResult success(String redirectPath, String cookieValue, int lifetimeSeconds) {
      return new IdpCallbackResult(true, redirectPath, cookieValue, lifetimeSeconds);
    }

    static IdpCallbackResult error(String safeErrorCode) {
      return new IdpCallbackResult(false, "/login?authError=" + safeErrorCode, null, 0);
    }

    @Override
    public String toString() {
      return "IdpCallbackResult[success="
          + success
          + ", redirectPath="
          + redirectPath
          + ", sessionCookie=<redacted>]";
    }
  }

  public record ParsedSessionCookie(String sessionId, String sessionToken) {
    @Override
    public String toString() {
      return "ParsedSessionCookie[sessionId=" + sessionId + ", sessionToken=<redacted>]";
    }
  }

  private record CachedValidation(ValidatedSession session, Instant cachedUntil) {}

  @Inject
  public ZitadelSessionService(
      AppConfig appConfig, ZitadelSessionClient client, UserService userService) {
    this(appConfig, client, userService, Clock.systemUTC());
  }

  ZitadelSessionService(
      AppConfig appConfig, ZitadelSessionClient client, UserService userService, Clock clock) {
    this.appConfig = appConfig;
    this.client = client;
    this.userService = userService;
    this.clock = clock;
  }

  public AuthSessionResult login(String rawIdentifier, String rawPassword, String clientIp) {
    requireSessionApiReady();
    checkAndRecordRateLimit("login", clientIp);

    String identifier = validateIdentifier(rawIdentifier);
    String password = validateLoginPassword(rawPassword);
    int lifetime = appConfig.auth().sessionLifetimeSeconds();

    SessionCredentials creds =
        client.createPasswordSession(resolveLoginName(identifier), password, lifetime);
    return establishSession(
        creds,
        lifetime,
        "login",
        () ->
            AppException.unauthorized(
                "invalid_credentials", "E-Mail/Benutzername oder Passwort ungültig"));
  }

  /**
   * Step 1 of passkey login: creates a Zitadel session holding only the user check and a WebAuthn
   * challenge. The session ID and token go into an HttpOnly cookie; the browser only gets the
   * request options. Unknown users and users without passkeys fail with the same generic error.
   */
  public PasskeyLoginStart startPasskeyLogin(String rawIdentifier, String clientIp) {
    String domain = requirePasskeyDomain();
    checkAndRecordRateLimit("passkey_login", clientIp);
    String identifier = validateIdentifier(rawIdentifier);

    WebAuthnChallenge challenge =
        client.createWebAuthnSession(
            resolveLoginName(identifier), domain, PASSKEY_CHALLENGE_MAX_AGE_SECONDS);
    LOG.info("component=auth op=passkey_login_start status=success");
    return new PasskeyLoginStart(
        challenge.publicKey(), formatSessionCookie(challenge.credentials()));
  }

  /**
   * Step 2 of passkey login: checks the browser assertion against the pending session. The pending
   * session is not terminated when the check fails: it has no verified factor, expires after {@link
   * #PASSKEY_CHALLENGE_MAX_AGE_SECONDS}, and terminating it would let a replayed or
   * double-submitted request end a session that a parallel request just verified.
   */
  public AuthSessionResult finishPasskeyLogin(
      String rawPendingCookie, JsonNode credential, String clientIp) {
    requirePasskeyDomain();
    checkAndRecordRateLimit("passkey_login", clientIp);

    ParsedSessionCookie pending =
        parseSessionCookie(rawPendingCookie)
            .orElseThrow(() -> {
              LOG.info("component=auth op=passkey_login_finish status=missing_pending_session");
              return passkeyFailed();
            });
    Map<String, Object> assertion = Passkeys.parseAssertion(credential);
    int lifetime = appConfig.auth().sessionLifetimeSeconds();

    String verifiedToken = client.checkWebAuthnSession(pending.sessionId(), assertion, lifetime);
    return establishSession(
        new SessionCredentials(pending.sessionId(), verifiedToken),
        lifetime,
        "passkey_login",
        ZitadelSessionService::passkeyFailed);
  }

  /** Relying-party domain for passkeys; fails when passkeys cannot work in this deployment. */
  String requirePasskeyDomain() {
    requireSessionApiReady();
    return Passkeys.rpDomain(appConfig.auth().publicUrl())
        .orElseThrow(() ->
            new AppException(
                Response.Status.SERVICE_UNAVAILABLE,
                "passkeys_not_configured",
                "Passkeys sind nicht konfiguriert"));
  }

  /**
   * Validates a freshly checked session, provisions the local user and builds the cookie. Any
   * failure after the check terminates the session so that it cannot be reused.
   */
  private AuthSessionResult establishSession(
      SessionCredentials creds, int lifetime, String op, Supplier<AppException> invalid) {
    ValidatedSession validated =
        client
            .validateSession(creds.sessionId(), creds.sessionToken())
            .orElseThrow(() -> {
              client.terminateSession(creds.sessionId(), creds.sessionToken());
              return invalid.get();
            });

    ZitadelUserProfile profile = client.getUser(validated.userId());
    AppUser user = userService.findOrProvisionFromOidc(toOidcClaims(profile));
    if (!user.active) {
      client.terminateSession(creds.sessionId(), creds.sessionToken());
      LOG.warnf("component=auth op=%s status=inactive_user userId=%d", op, user.id);
      throw AppException.forbidden("user_inactive", "Dieses Konto wurde deaktiviert");
    }

    String cookieValue = formatSessionCookie(creds);
    cacheValidation(cookieValue, validated);
    LOG.infof("component=auth op=%s status=success userId=%d", op, user.id);
    return new AuthSessionResult(user, cookieValue, lifetime);
  }

  private static AppException passkeyFailed() {
    return AppException.unauthorized("passkey_failed", "Anmeldung mit Passkey nicht möglich");
  }

  public AuthSessionResult register(
      String rawEmail,
      String rawPassword,
      String rawGivenName,
      String rawFamilyName,
      String rawDisplayName,
      String clientIp) {
    requireSessionApiReady();
    checkAndRecordRateLimit("register", clientIp);

    String email = validateRegistrationEmail(rawEmail);
    String password = validateRegistrationPassword(rawPassword);
    String givenName = validateName(rawGivenName, "givenName");
    String familyName = validateName(rawFamilyName, "familyName");
    String displayName =
        (rawDisplayName != null && !rawDisplayName.isBlank())
            ? validateName(rawDisplayName, "displayName")
            : buildDisplayName(givenName, familyName);

    String zitadelUserId =
        client.createHumanUser(
            new CreateHumanUserCommand(
                email,
                givenName,
                familyName,
                displayName,
                Optional.of(password),
                Optional.empty()));

    AppUser user =
        userService.findOrProvisionFromOidc(
            new OidcClaims(
                zitadelUserId, derivePreferredUsername(null, email), email, displayName, Set.of()));

    int lifetime = appConfig.auth().sessionLifetimeSeconds();
    SessionCredentials creds = client.createPasswordSession(email, password, lifetime);
    String cookieValue = formatSessionCookie(creds);
    Instant expiresAt = clock.instant().plusSeconds(lifetime);
    cacheValidation(
        cookieValue,
        new ValidatedSession(creds.sessionId(), zitadelUserId, email, displayName, expiresAt));

    LOG.infof("component=auth op=register status=success userId=%d", user.id);
    return new AuthSessionResult(user, cookieValue, lifetime);
  }

  public IdpStartFlowResult startIdpLogin(String rawProvider, String publicBaseUrl) {
    requireSessionApiReady();

    String provider = validateProvider(rawProvider);
    String idpId = resolveIdpId(provider);
    String baseUrl = normalizeBaseUrl(publicBaseUrl);

    String state = generateRandomState();
    String encodedState = URLEncoder.encode(state, StandardCharsets.UTF_8);
    String successUrl = baseUrl + "/api/auth/idp/callback?state=" + encodedState;
    String failureUrl =
        baseUrl + "/api/auth/idp/callback?state=" + encodedState + "&error=idp_failed";

    IdpIntentStartResult started = client.startIdpIntent(idpId, successUrl, failureUrl);
    LOG.infof("component=auth op=idp_start status=success provider=%s", provider);
    return new IdpStartFlowResult(started.authUrl(), state);
  }

  public IdpCallbackResult handleIdpCallback(
      String expectedStateCookie,
      String stateParam,
      String errorParam,
      String intentId,
      String intentToken) {
    if (!isSessionApiReady()) {
      return IdpCallbackResult.error("idp_failed");
    }
    if (!isMatchingState(expectedStateCookie, stateParam)) {
      LOG.warn("component=auth op=idp_callback status=invalid_state");
      return IdpCallbackResult.error("invalid_state");
    }
    if (errorParam != null && !errorParam.isBlank()) {
      String safeCode = mapSafeCallbackError(errorParam);
      LOG.warnf("component=auth op=idp_callback status=provider_error code=%s", safeCode);
      return IdpCallbackResult.error(safeCode);
    }
    if (!isSafeId(intentId) || !isValidToken(intentToken)) {
      LOG.warn("component=auth op=idp_callback status=invalid_params");
      return IdpCallbackResult.error("idp_failed");
    }

    final IdpIntentDetails intent;
    try {
      intent = client.retrieveIdpIntent(intentId, intentToken);
    } catch (AppException e) {
      LOG.warnf("component=auth op=idp_callback status=retrieve_failed code=%s", e.code());
      return IdpCallbackResult.error("idp_failed");
    }

    final String zitadelUserId;
    final AppUser localUser;

    if (intent.userId() != null && !intent.userId().isBlank()) {
      zitadelUserId = intent.userId();
      try {
        ZitadelUserProfile profile = client.getUser(zitadelUserId);
        localUser = userService.findOrProvisionFromOidc(toOidcClaims(profile));
      } catch (AppException e) {
        LOG.warnf("component=auth op=idp_callback status=profile_failed code=%s", e.code());
        return IdpCallbackResult.error("idp_failed");
      }
    } else {
      if (intent.idpLink() == null) {
        LOG.warn("component=auth op=idp_callback status=missing_idp_link");
        return IdpCallbackResult.error("idp_failed");
      }
      final String email;
      try {
        email = validateRegistrationEmail(intent.email());
      } catch (AppException e) {
        LOG.warn("component=auth op=idp_callback status=invalid_idp_email");
        return IdpCallbackResult.error("idp_failed");
      }

      ResolvedName resolvedName =
          resolveNameWithFallback(
              intent.givenName(), intent.familyName(), intent.displayName(), email);
      IdpLink sanitizedLink =
          new IdpLink(
              intent.idpLink().idpId(),
              intent.idpLink().userId(),
              intent.idpLink().userName().isBlank() ? email : intent.idpLink().userName());

      try {
        zitadelUserId =
            client.createHumanUser(
                new CreateHumanUserCommand(
                    email,
                    resolvedName.givenName(),
                    resolvedName.familyName(),
                    resolvedName.displayName(),
                    Optional.empty(),
                    Optional.of(sanitizedLink)));
      } catch (AppException e) {
        if (e.status() == Response.Status.CONFLICT || "account_exists".equals(e.code())) {
          // Security invariant: never auto-link or auto-merge accounts by unverified email match.
          LOG.warn("component=auth op=idp_callback status=account_exists");
          return IdpCallbackResult.error("account_exists");
        }
        LOG.warnf("component=auth op=idp_callback status=create_user_failed code=%s", e.code());
        return IdpCallbackResult.error("idp_failed");
      }

      localUser =
          userService.findOrProvisionFromOidc(
              new OidcClaims(
                  zitadelUserId,
                  derivePreferredUsername(null, email),
                  email,
                  resolvedName.displayName(),
                  Set.of()));
    }

    if (!localUser.active) {
      LOG.warnf("component=auth op=idp_callback status=inactive_user userId=%d", localUser.id);
      return IdpCallbackResult.error("idp_failed");
    }

    int lifetime = appConfig.auth().sessionLifetimeSeconds();
    final SessionCredentials creds;
    try {
      creds = client.createIdpSession(zitadelUserId, intentId, intentToken, lifetime);
    } catch (AppException e) {
      LOG.warnf("component=auth op=idp_callback status=session_create_failed code=%s", e.code());
      return IdpCallbackResult.error("idp_failed");
    }

    String cookieValue = formatSessionCookie(creds);
    Instant expiresAt = clock.instant().plusSeconds(lifetime);
    cacheValidation(
        cookieValue,
        new ValidatedSession(
            creds.sessionId(), zitadelUserId, localUser.email, localUser.displayName, expiresAt));

    LOG.infof("component=auth op=idp_callback status=success userId=%d", localUser.id);
    return IdpCallbackResult.success("/", cookieValue, lifetime);
  }

  public void logout(String rawSessionCookie) {
    if (rawSessionCookie == null || rawSessionCookie.isBlank()) {
      return;
    }
    String cacheKey = sha256Hex(rawSessionCookie);
    validationCache.remove(cacheKey);

    Optional<ParsedSessionCookie> parsed = parseSessionCookie(rawSessionCookie);
    if (parsed.isEmpty()) {
      return;
    }
    if (isSessionApiReady()) {
      client.terminateSession(parsed.get().sessionId(), parsed.get().sessionToken());
    }
    LOG.info("component=auth op=logout status=success");
  }

  public Optional<AuthenticatedSession> authenticateSessionCookie(String rawSessionCookie) {
    if (!isSessionApiReady()) {
      return Optional.empty();
    }
    Optional<ParsedSessionCookie> parsedOpt = parseSessionCookie(rawSessionCookie);
    if (parsedOpt.isEmpty()) {
      return Optional.empty();
    }
    ParsedSessionCookie parsed = parsedOpt.get();
    String cacheKey = sha256Hex(rawSessionCookie);
    Instant now = clock.instant();

    ValidatedSession validated = null;
    CachedValidation cached = validationCache.get(cacheKey);
    if (cached != null) {
      if (cached.cachedUntil().isAfter(now) && cached.session().expiresAt().isAfter(now)) {
        validated = cached.session();
      } else {
        validationCache.remove(cacheKey, cached);
      }
    }

    if (validated == null) {
      Optional<ValidatedSession> remote =
          client.validateSession(parsed.sessionId(), parsed.sessionToken());
      if (remote.isEmpty()) {
        validationCache.remove(cacheKey);
        return Optional.empty();
      }
      validated = remote.get();
      cacheValidation(rawSessionCookie, validated);
    }

    String email =
        validated.loginName() != null && validated.loginName().contains("@")
            ? validated.loginName()
            : null;
    AppUser user =
        userService.findOrProvisionFromOidc(
            new OidcClaims(
                validated.userId(),
                derivePreferredUsername(validated.loginName(), email),
                email,
                validated.displayName(),
                Set.of()));
    return Optional.of(new AuthenticatedSession(user, validated.sessionId()));
  }

  public static Optional<ParsedSessionCookie> parseSessionCookie(String raw) {
    if (raw == null || raw.isBlank() || raw.length() > MAX_COOKIE_LENGTH) {
      return Optional.empty();
    }
    if (containsControlOrWhitespace(raw)) {
      return Optional.empty();
    }
    int dotIdx = raw.indexOf('.');
    if (dotIdx <= 0 || dotIdx >= raw.length() - 1) {
      return Optional.empty();
    }
    String sessionId = raw.substring(0, dotIdx);
    String sessionToken = raw.substring(dotIdx + 1);
    if (!isSafeId(sessionId) || !isValidToken(sessionToken)) {
      return Optional.empty();
    }
    return Optional.of(new ParsedSessionCookie(sessionId, sessionToken));
  }

  void clearRateLimiterAndCacheForTest() {
    validationCache.clear();
    rateLimitBuckets.clear();
  }

  private void cacheValidation(String rawCookie, ValidatedSession validated) {
    Instant now = clock.instant();
    evictExpiredCacheIfOversized(now);
    Instant ttlCutoff = now.plus(VALIDATION_CACHE_TTL);
    Instant cachedUntil =
        validated.expiresAt().isBefore(ttlCutoff) ? validated.expiresAt() : ttlCutoff;
    if (cachedUntil.isAfter(now)) {
      validationCache.put(sha256Hex(rawCookie), new CachedValidation(validated, cachedUntil));
    }
  }

  private void evictExpiredCacheIfOversized(Instant now) {
    if (validationCache.size() < MAX_CACHE_ENTRIES) {
      return;
    }
    Iterator<Map.Entry<String, CachedValidation>> it = validationCache.entrySet().iterator();
    while (it.hasNext()) {
      Map.Entry<String, CachedValidation> entry = it.next();
      if (!entry.getValue().cachedUntil().isAfter(now)) {
        it.remove();
      }
    }
  }

  private void checkAndRecordRateLimit(String action, String clientIp) {
    String normalizedIp = (clientIp == null || clientIp.isBlank()) ? "unknown" : clientIp.trim();
    String bucketKey = action + ":" + normalizedIp;
    Instant now = clock.instant();
    Instant cutoff = now.minus(RATE_LIMIT_WINDOW);

    evictExpiredRateLimitBucketsIfOversized(cutoff);

    Deque<Instant> timestamps =
        rateLimitBuckets.computeIfAbsent(bucketKey, k -> new ArrayDeque<>());
    synchronized (timestamps) {
      while (!timestamps.isEmpty() && timestamps.peekFirst().isBefore(cutoff)) {
        timestamps.pollFirst();
      }
      if (timestamps.size() >= RATE_LIMIT_MAX_ATTEMPTS) {
        LOG.warnf("component=auth op=%s status=rate_limited", action);
        throw AppException.tooManyRequests(
            "rate_limited", "Zu viele Versuche. Bitte warte einige Minuten.");
      }
      timestamps.addLast(now);
    }
  }

  private void evictExpiredRateLimitBucketsIfOversized(Instant cutoff) {
    if (rateLimitBuckets.size() < MAX_RATE_LIMIT_KEYS) {
      return;
    }
    Iterator<Map.Entry<String, Deque<Instant>>> it = rateLimitBuckets.entrySet().iterator();
    while (it.hasNext()) {
      Map.Entry<String, Deque<Instant>> entry = it.next();
      Deque<Instant> deque = entry.getValue();
      synchronized (deque) {
        while (!deque.isEmpty() && deque.peekFirst().isBefore(cutoff)) {
          deque.pollFirst();
        }
        if (deque.isEmpty()) {
          it.remove();
        }
      }
    }
  }

  private boolean isSessionApiReady() {
    AppConfig.Auth auth = appConfig.auth();
    return "zitadel".equals(auth.mode())
        && auth.zitadelIssuer().map(s -> !s.isBlank()).orElse(false)
        && auth.zitadelServiceToken().map(s -> !s.isBlank()).orElse(false);
  }

  void requireSessionApiReady() {
    AppConfig.Auth auth = appConfig.auth();
    if (!"zitadel".equals(auth.mode())) {
      throw AppException.notFound("auth_not_enabled", "Zitadel-Anmeldung ist nicht aktiviert");
    }
    if (!isSessionApiReady()) {
      throw new AppException(
          Response.Status.SERVICE_UNAVAILABLE,
          "auth_not_configured",
          "Zitadel Session Auth ist nicht vollständig konfiguriert");
    }
  }

  /**
   * Zitadel's session check does not resolve email addresses to users on every instance, so an
   * email identifier is mapped to the owning user's login name first. Unknown or ambiguous emails
   * fall through unchanged and fail the session check as invalid credentials.
   */
  private String resolveLoginName(String identifier) {
    if (!identifier.contains("@")) {
      return identifier;
    }
    return client.findLoginNameByEmail(identifier).orElse(identifier);
  }

  private String resolveIdpId(String provider) {
    Optional<String> idpIdOpt =
        "google".equals(provider) ? appConfig.auth().zitadelGoogleIdpId() : Optional.empty();
    String idpId = idpIdOpt != null ? idpIdOpt.orElse("").trim() : "";
    if (idpId.isEmpty() || !isSafeId(idpId)) {
      throw AppException.badRequest(
          "idp_not_configured", "Dieser Anmeldeanbieter ist nicht konfiguriert");
    }
    return idpId;
  }

  private String generateRandomState() {
    byte[] bytes = new byte[IDP_STATE_BYTES];
    new SecureRandom().nextBytes(bytes);
    return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
  }

  private static boolean isMatchingState(String expectedCookie, String stateParam) {
    if (expectedCookie == null
        || stateParam == null
        || !SAFE_STATE_PATTERN.matcher(expectedCookie).matches()
        || !SAFE_STATE_PATTERN.matcher(stateParam).matches()) {
      return false;
    }
    return MessageDigest.isEqual(
        expectedCookie.getBytes(StandardCharsets.UTF_8),
        stateParam.getBytes(StandardCharsets.UTF_8));
  }

  private static String mapSafeCallbackError(String rawError) {
    String lower = rawError.trim().toLowerCase(Locale.ROOT);
    if ("cancelled".equals(lower)
        || "access_denied".equals(lower)
        || "user_cancelled".equals(lower)) {
      return "cancelled";
    }
    return "idp_failed";
  }

  private static String normalizeBaseUrl(String rawBaseUrl) {
    String validated = HttpZitadelSessionClient.validateIssuerUri(rawBaseUrl).toString();
    while (validated.endsWith("/")) {
      validated = validated.substring(0, validated.length() - 1);
    }
    return validated;
  }

  private static String formatSessionCookie(SessionCredentials creds) {
    return creds.sessionId() + "." + creds.sessionToken();
  }

  private static OidcClaims toOidcClaims(ZitadelUserProfile profile) {
    String displayName = profile.displayName();
    if (displayName == null || displayName.isBlank()) {
      displayName = buildDisplayName(profile.givenName(), profile.familyName());
    }
    return new OidcClaims(
        profile.userId(),
        derivePreferredUsername(profile.username(), profile.email()),
        profile.email(),
        displayName,
        Set.of());
  }

  private static String derivePreferredUsername(String rawUsername, String email) {
    if (rawUsername != null && !rawUsername.isBlank() && !rawUsername.contains("@")) {
      return rawUsername.trim();
    }
    if (email != null && email.contains("@")) {
      return email.substring(0, email.indexOf('@'));
    }
    return rawUsername;
  }

  private record ResolvedName(String givenName, String familyName, String displayName) {}

  private static ResolvedName resolveNameWithFallback(
      String rawGiven, String rawFamily, String rawDisplay, String email) {
    String cleanGiven = sanitizeOptionalName(rawGiven);
    String cleanFamily = sanitizeOptionalName(rawFamily);
    String cleanDisplay = sanitizeOptionalName(rawDisplay);

    String localPart = email.substring(0, email.indexOf('@'));
    String cleanLocal = sanitizeOptionalName(localPart);
    if (cleanLocal == null) {
      cleanLocal = "Mitglied";
    }

    if (cleanGiven == null && cleanFamily == null) {
      String[] parts = cleanLocal.split("[._-]+");
      ListParts split = extractTwoParts(parts);
      if (split != null) {
        cleanGiven = split.first();
        cleanFamily = split.second();
      } else {
        cleanGiven = cleanLocal;
        cleanFamily = "Mitglied";
      }
      if (cleanDisplay == null) {
        cleanDisplay = cleanLocal;
      }
    } else if (cleanGiven == null) {
      cleanGiven = cleanLocal;
      if (cleanDisplay == null) {
        cleanDisplay = cleanFamily;
      }
    } else if (cleanFamily == null) {
      cleanFamily = "Mitglied";
      if (cleanDisplay == null) {
        cleanDisplay = cleanGiven;
      }
    }

    if (cleanDisplay == null) {
      cleanDisplay = buildDisplayName(cleanGiven, cleanFamily);
    }
    return new ResolvedName(cleanGiven, cleanFamily, cleanDisplay);
  }

  private record ListParts(String first, String second) {}

  private static ListParts extractTwoParts(String[] parts) {
    String first = null;
    String second = null;
    for (String part : parts) {
      String cleaned = sanitizeOptionalName(part);
      if (cleaned != null) {
        if (first == null) {
          first = cleaned;
        } else if (second == null) {
          second = cleaned;
          break;
        }
      }
    }
    return (first != null && second != null) ? new ListParts(first, second) : null;
  }

  private static String sanitizeOptionalName(String raw) {
    if (raw == null || raw.isBlank()) {
      return null;
    }
    String cleaned = raw.replaceAll("[\\p{Cntrl}]", "").trim();
    if (cleaned.isEmpty()) {
      return null;
    }
    return cleaned.length() > MAX_NAME_LENGTH ? cleaned.substring(0, MAX_NAME_LENGTH) : cleaned;
  }

  private static String buildDisplayName(String givenName, String familyName) {
    String g = givenName == null ? "" : givenName.trim();
    String f = familyName == null ? "" : familyName.trim();
    String combined = (g + " " + f).trim();
    if (combined.isEmpty()) {
      return "Mitglied";
    }
    return combined.length() > MAX_NAME_LENGTH ? combined.substring(0, MAX_NAME_LENGTH) : combined;
  }

  private static String validateIdentifier(String raw) {
    if (raw == null || containsControlChars(raw)) {
      throw AppException.badRequest("invalid_identifier", "E-Mail oder Benutzername ist ungültig");
    }
    String trimmed = raw.trim();
    if (trimmed.isEmpty() || trimmed.length() > MAX_IDENTIFIER_LENGTH) {
      throw AppException.badRequest(
          "invalid_identifier", "E-Mail oder Benutzername ist erforderlich");
    }
    return trimmed;
  }

  private static String validateLoginPassword(String raw) {
    if (raw == null
        || raw.isEmpty()
        || raw.length() > MAX_PASSWORD_LENGTH
        || containsControlChars(raw)) {
      throw AppException.badRequest("invalid_password", "Passwort ist ungültig");
    }
    return raw;
  }

  private static String validateRegistrationEmail(String raw) {
    if (raw == null || containsControlChars(raw)) {
      throw AppException.badRequest("invalid_email", "E-Mail-Adresse ist ungültig");
    }
    String trimmed = raw.trim().toLowerCase(Locale.ROOT);
    return UserValidation.validateEmail(trimmed);
  }

  private static String validateRegistrationPassword(String raw) {
    if (raw == null
        || raw.length() < MIN_REGISTER_PASSWORD_LENGTH
        || raw.length() > MAX_PASSWORD_LENGTH
        || containsControlChars(raw)) {
      throw AppException.badRequest(
          "invalid_password",
          "Passwort muss zwischen "
              + MIN_REGISTER_PASSWORD_LENGTH
              + " und "
              + MAX_PASSWORD_LENGTH
              + " Zeichen lang sein");
    }
    return raw;
  }

  private static String validateName(String raw, String field) {
    if (raw == null || containsControlChars(raw)) {
      throw AppException.badRequest("invalid_" + field, "Name ist ungültig");
    }
    String trimmed = raw.trim();
    if (trimmed.isEmpty() || trimmed.length() > MAX_NAME_LENGTH) {
      throw AppException.badRequest(
          "invalid_" + field, "Name muss zwischen 1 und " + MAX_NAME_LENGTH + " Zeichen lang sein");
    }
    return trimmed;
  }

  private static String validateProvider(String rawProvider) {
    if ("google".equals(rawProvider)) {
      return rawProvider;
    }
    throw AppException.badRequest("invalid_provider", "Anbieter muss 'google' sein");
  }

  private static boolean isSafeId(String value) {
    return value != null && SAFE_ID_PATTERN.matcher(value).matches();
  }

  private static boolean isValidToken(String value) {
    return value != null
        && !value.isEmpty()
        && value.length() <= MAX_TOKEN_LENGTH
        && !containsControlOrWhitespace(value);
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

  private static boolean containsControlOrWhitespace(String value) {
    for (int i = 0; i < value.length(); i++) {
      char ch = value.charAt(i);
      if (ch <= 0x20 || ch == 0x7F) {
        return true;
      }
    }
    return false;
  }

  static String sha256Hex(String input) {
    try {
      MessageDigest digest = MessageDigest.getInstance("SHA-256");
      byte[] hash = digest.digest(input.getBytes(StandardCharsets.UTF_8));
      return HexFormat.of().formatHex(hash);
    } catch (NoSuchAlgorithmException e) {
      throw AppException.internalError("hash_error", "Interner Fehler bei der Verarbeitung", e);
    }
  }
}
