package bar.app.security;

import bar.app.common.AppConfig;
import bar.app.user.entity.AppUser;
import io.quarkus.security.AuthenticationCompletionException;
import io.quarkus.security.identity.IdentityProviderManager;
import io.quarkus.security.identity.SecurityIdentity;
import io.quarkus.security.identity.request.AuthenticationRequest;
import io.quarkus.security.runtime.QuarkusSecurityIdentity;
import io.quarkus.vertx.http.runtime.security.ChallengeData;
import io.quarkus.vertx.http.runtime.security.HttpAuthenticationMechanism;
import io.smallrye.mutiny.Uni;
import io.smallrye.mutiny.infrastructure.Infrastructure;
import io.vertx.core.http.Cookie;
import io.vertx.core.http.HttpMethod;
import io.vertx.core.http.HttpServerRequest;
import io.vertx.ext.web.RoutingContext;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.net.URI;
import java.util.Locale;
import java.util.Optional;
import java.util.Set;
import org.jboss.logging.Logger;

@ApplicationScoped
public class ZitadelSessionHttpAuthenticationMechanism implements HttpAuthenticationMechanism {

  public static final String ATTR_SESSION_ID = "zitadelSessionId";
  public static final String CSRF_HEADER_NAME = "X-Requested-With";
  public static final String CSRF_HEADER_VALUE = "bar-webapp";

  private static final Logger LOG =
      Logger.getLogger(ZitadelSessionHttpAuthenticationMechanism.class);

  private static final Set<HttpMethod> MUTATING_METHODS =
      Set.of(HttpMethod.POST, HttpMethod.PUT, HttpMethod.PATCH, HttpMethod.DELETE);

  private static final Set<String> CSRF_EXEMPT_PATHS =
      Set.of(
          "/api/auth/login", "/api/auth/register", "/api/auth/idp/start", "/api/auth/idp/callback");

  private static final String CSRF_REJECTED_JSON =
      "{\"error\":{\"code\":\"csrf_rejected\",\"message\":\"Sicherheitsprüfung fehlgeschlagen. Bitte lade die Seite neu.\"}}";

  private final AppConfig appConfig;
  private final ZitadelSessionService sessionService;

  @Inject
  public ZitadelSessionHttpAuthenticationMechanism(
      AppConfig appConfig, ZitadelSessionService sessionService) {
    this.appConfig = appConfig;
    this.sessionService = sessionService;
  }

  @Override
  public Uni<SecurityIdentity> authenticate(
      RoutingContext context, IdentityProviderManager identityProviderManager) {
    if (!"zitadel".equals(appConfig.auth().mode())) {
      return Uni.createFrom().nullItem();
    }

    String rawSessionCookie = extractSessionCookie(context);
    if (rawSessionCookie == null || rawSessionCookie.isBlank()) {
      return Uni.createFrom().nullItem();
    }

    String path = resolvePath(context);
    HttpMethod method = context.request().method();

    if (requiresMutatingCsrfCheck(method, path) && !isCsrfValid(context)) {
      LOG.warnf("component=auth op=csrf status=rejected method=%s path=%s", method, path);
      return rejectCsrf(context);
    }

    if (isWebSocketPath(path) && !isWebSocketOriginValid(context)) {
      LOG.warnf("component=auth op=ws_origin status=rejected path=%s", path);
      return rejectCsrf(context);
    }

    return Uni.createFrom()
        .item(() ->
            sessionService
                .authenticateSessionCookie(rawSessionCookie)
                .map(auth -> buildSessionIdentity(auth.user(), auth.sessionId()))
                .orElse(null))
        .runSubscriptionOn(Infrastructure.getDefaultWorkerPool());
  }

  @Override
  public Uni<ChallengeData> getChallenge(RoutingContext context) {
    if (!"zitadel".equals(appConfig.auth().mode())) {
      return Uni.createFrom().nullItem();
    }
    return Uni.createFrom().item(new ChallengeData(401, null, null));
  }

  @Override
  public Set<Class<? extends AuthenticationRequest>> getCredentialTypes() {
    return Set.of();
  }

  public static SecurityIdentity buildSessionIdentity(AppUser user, String sessionId) {
    QuarkusSecurityIdentity.Builder builder =
        QuarkusSecurityIdentity.builder()
            .setPrincipal(() -> user.username)
            .setAnonymous(false)
            .addAttribute(LocalRoleIdentityAugmentor.ATTR_APP_USER_ID, user.id)
            .addAttribute(ATTR_SESSION_ID, sessionId);
    if (user.active && user.roles != null) {
      builder.addRoles(user.roles);
    }
    return builder.build();
  }

  public boolean isCsrfValid(RoutingContext context) {
    if (context == null || context.request() == null) {
      return false;
    }
    String xrw = context.request().getHeader(CSRF_HEADER_NAME);
    if (CSRF_HEADER_VALUE.equals(xrw)) {
      return true;
    }
    String origin = context.request().getHeader("Origin");
    return isSameOrigin(origin, context.request());
  }

  private boolean isWebSocketOriginValid(RoutingContext context) {
    String origin = context.request().getHeader("Origin");
    if (origin == null || origin.isBlank()) {
      return true;
    }
    return isSameOrigin(origin, context.request());
  }

  private boolean isSameOrigin(String rawOrigin, HttpServerRequest request) {
    String normalizedOrigin = normalizeOrigin(rawOrigin);
    if (normalizedOrigin == null) {
      return false;
    }

    Optional<String> publicUrlOpt = appConfig.auth().publicUrl();
    if (publicUrlOpt != null && publicUrlOpt.isPresent() && !publicUrlOpt.get().isBlank()) {
      String configuredOrigin = normalizeOrigin(publicUrlOpt.get());
      if (normalizedOrigin.equals(configuredOrigin)) {
        return true;
      }
    }

    String requestOrigin = resolveEffectiveRequestOrigin(request);
    return normalizedOrigin.equals(requestOrigin);
  }

  private static String resolveEffectiveRequestOrigin(HttpServerRequest request) {
    if (request == null) {
      return null;
    }
    String proto = firstHeaderToken(request.getHeader("X-Forwarded-Proto"));
    if (proto == null || proto.isBlank()) {
      proto = request.scheme();
    }
    if (proto == null || proto.isBlank()) {
      return null;
    }

    String host = firstHeaderToken(request.getHeader("X-Forwarded-Host"));
    if (host == null || host.isBlank()) {
      host = request.getHeader("Host");
    }
    if ((host == null || host.isBlank()) && request.authority() != null) {
      host = request.authority().toString();
    }
    if (host == null || host.isBlank()) {
      return null;
    }
    return normalizeOrigin(proto.trim() + "://" + host.trim());
  }

  private static String normalizeOrigin(String raw) {
    if (raw == null || raw.isBlank()) {
      return null;
    }
    final URI uri;
    try {
      uri = URI.create(raw.trim());
    } catch (IllegalArgumentException e) {
      return null;
    }
    String scheme = uri.getScheme();
    String host = uri.getHost();
    if (scheme == null || host == null || host.isBlank() || uri.getRawUserInfo() != null) {
      return null;
    }
    String lowerScheme = scheme.toLowerCase(Locale.ROOT);
    if (!"https".equals(lowerScheme) && !"http".equals(lowerScheme)) {
      return null;
    }
    int port = uri.getPort();
    boolean defaultPort =
        port < 0
            || ("http".equals(lowerScheme) && port == 80)
            || ("https".equals(lowerScheme) && port == 443);
    String lowerHost = host.toLowerCase(Locale.ROOT);
    return defaultPort
        ? lowerScheme + "://" + lowerHost
        : lowerScheme + "://" + lowerHost + ":" + port;
  }

  private static String firstHeaderToken(String header) {
    if (header == null || header.isBlank()) {
      return null;
    }
    int comma = header.indexOf(',');
    return (comma >= 0 ? header.substring(0, comma) : header).trim();
  }

  private static boolean requiresMutatingCsrfCheck(HttpMethod method, String path) {
    if (method == null || !MUTATING_METHODS.contains(method)) {
      return false;
    }
    return path == null || !CSRF_EXEMPT_PATHS.contains(path);
  }

  private static boolean isWebSocketPath(String path) {
    return path != null && (path.equals("/ws") || path.startsWith("/ws/"));
  }

  private static String resolvePath(RoutingContext context) {
    String normalized = context.normalizedPath();
    if (normalized != null) {
      return normalized;
    }
    return context.request() != null ? context.request().path() : null;
  }

  private static String extractSessionCookie(RoutingContext context) {
    if (context == null || context.request() == null) {
      return null;
    }
    Cookie cookie = context.request().getCookie(ZitadelSessionService.SESSION_COOKIE_NAME);
    if (cookie != null && cookie.getValue() != null) {
      return cookie.getValue();
    }
    String cookieHeader = context.request().getHeader("Cookie");
    if (cookieHeader == null || cookieHeader.isBlank()) {
      return null;
    }
    String prefix = ZitadelSessionService.SESSION_COOKIE_NAME + "=";
    for (String part : cookieHeader.split(";")) {
      String trimmed = part.trim();
      if (trimmed.startsWith(prefix)) {
        return trimmed.substring(prefix.length());
      }
    }
    return null;
  }

  private static Uni<SecurityIdentity> rejectCsrf(RoutingContext context) {
    if (!context.response().ended()) {
      context
          .response()
          .setStatusCode(403)
          .putHeader("Content-Type", "application/json")
          .end(CSRF_REJECTED_JSON);
    }
    return Uni.createFrom()
        .failure(
            new AuthenticationCompletionException(
                "Sicherheitsprüfung fehlgeschlagen. Bitte lade die Seite neu."));
  }
}
