package bar.app.security;

import bar.app.common.AppConfig;
import bar.app.common.AppException;
import bar.app.common.ErrorResponse;
import bar.app.security.ZitadelSessionService.AuthSessionResult;
import bar.app.security.ZitadelSessionService.IdpCallbackResult;
import bar.app.security.ZitadelSessionService.IdpStartFlowResult;
import bar.app.security.ZitadelSessionService.PasskeyLoginStart;
import bar.app.user.entity.UserDTO;
import io.quarkus.runtime.annotations.RegisterForReflection;
import io.vertx.ext.web.RoutingContext;
import jakarta.annotation.security.PermitAll;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.CookieParam;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.Context;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.NewCookie;
import jakarta.ws.rs.core.Response;
import jakarta.ws.rs.core.UriInfo;
import java.util.Locale;
import java.util.Optional;
import tools.jackson.databind.JsonNode;

@Path("/api/auth")
@Produces(MediaType.APPLICATION_JSON)
public class AuthResource {

  private static final String IDP_COOKIE_PATH = "/api/auth/idp";
  private static final String PASSKEY_COOKIE_PATH = "/api/auth/passkey/login";

  private final AppConfig appConfig;
  private final ZitadelSessionService sessionService;
  private final ZitadelSessionHttpAuthenticationMechanism authMechanism;

  public record LoginRequest(String identifier, String password) {
    @Override
    public String toString() {
      return "LoginRequest[identifier=<redacted>, password=<redacted>]";
    }
  }

  public record RegisterRequest(
      String email, String password, String givenName, String familyName, String displayName) {
    @Override
    public String toString() {
      return "RegisterRequest[email=<redacted>, password=<redacted>]";
    }
  }

  public record IdpStartRequest(String provider) {}

  @RegisterForReflection
  public record IdpStartResponse(String authUrl) {}

  public record PasskeyLoginStartRequest(String identifier) {
    @Override
    public String toString() {
      return "PasskeyLoginStartRequest[identifier=<redacted>]";
    }
  }

  @RegisterForReflection
  public record PasskeyLoginStartResponse(JsonNode publicKey) {}

  public record PasskeyLoginFinishRequest(JsonNode credential) {
    @Override
    public String toString() {
      return "PasskeyLoginFinishRequest[credential=<redacted>]";
    }
  }

  @Inject
  public AuthResource(
      AppConfig appConfig,
      ZitadelSessionService sessionService,
      ZitadelSessionHttpAuthenticationMechanism authMechanism) {
    this.appConfig = appConfig;
    this.sessionService = sessionService;
    this.authMechanism = authMechanism;
  }

  @POST
  @Path("/login")
  @PermitAll
  @Consumes(MediaType.APPLICATION_JSON)
  public Response login(
      LoginRequest request, @Context RoutingContext routing, @Context UriInfo uriInfo) {
    if (request == null) {
      throw AppException.badRequest("invalid_request", "Anmeldedaten sind erforderlich");
    }
    AuthSessionResult result =
        sessionService.login(request.identifier(), request.password(), extractRemoteIp(routing));
    boolean secure = isSecureRequest(routing, uriInfo);
    return Response.ok(UserDTO.from(result.user()))
        .cookie(buildSessionCookie(result.cookieValue(), result.lifetimeSeconds(), secure))
        .build();
  }

  @POST
  @Path("/register")
  @PermitAll
  @Consumes(MediaType.APPLICATION_JSON)
  public Response register(
      RegisterRequest request, @Context RoutingContext routing, @Context UriInfo uriInfo) {
    if (request == null) {
      throw AppException.badRequest("invalid_request", "Registrierungsdaten sind erforderlich");
    }
    AuthSessionResult result =
        sessionService.register(
            request.email(),
            request.password(),
            request.givenName(),
            request.familyName(),
            request.displayName(),
            extractRemoteIp(routing));
    boolean secure = isSecureRequest(routing, uriInfo);
    return Response.status(Response.Status.CREATED)
        .entity(UserDTO.from(result.user()))
        .cookie(buildSessionCookie(result.cookieValue(), result.lifetimeSeconds(), secure))
        .build();
  }

  @POST
  @Path("/idp/start")
  @PermitAll
  @Consumes(MediaType.APPLICATION_JSON)
  public Response startIdp(
      IdpStartRequest request, @Context RoutingContext routing, @Context UriInfo uriInfo) {
    if (request == null) {
      throw AppException.badRequest("invalid_request", "Anbieter ist erforderlich");
    }
    String publicBaseUrl = resolvePublicBaseUrl(routing, uriInfo);
    IdpStartFlowResult result = sessionService.startIdpLogin(request.provider(), publicBaseUrl);
    boolean secure = isSecureRequest(routing, uriInfo);
    return Response.ok(new IdpStartResponse(result.authUrl()))
        .cookie(
            buildIdpStateCookie(
                result.state(), ZitadelSessionService.IDP_STATE_MAX_AGE_SECONDS, secure))
        .build();
  }

  @GET
  @Path("/idp/callback")
  @PermitAll
  public Response idpCallback(
      @QueryParam("state") String state,
      @QueryParam("error") String error,
      @QueryParam("id") String intentId,
      @QueryParam("token") String intentToken,
      @CookieParam(ZitadelSessionService.IDP_STATE_COOKIE_NAME) String stateCookie,
      @Context RoutingContext routing,
      @Context UriInfo uriInfo) {
    boolean secure = isSecureRequest(routing, uriInfo);
    IdpCallbackResult result =
        sessionService.handleIdpCallback(stateCookie, state, error, intentId, intentToken);

    Response.ResponseBuilder builder =
        Response.status(Response.Status.SEE_OTHER)
            .header("Location", result.redirectPath())
            .cookie(buildIdpStateCookie("", 0, secure));

    if (result.success() && result.sessionCookieValue() != null) {
      builder.cookie(
          buildSessionCookie(result.sessionCookieValue(), result.lifetimeSeconds(), secure));
    }
    return builder.build();
  }

  @POST
  @Path("/passkey/login/start")
  @PermitAll
  @Consumes(MediaType.APPLICATION_JSON)
  public Response startPasskeyLogin(
      PasskeyLoginStartRequest request, @Context RoutingContext routing, @Context UriInfo uriInfo) {
    requireCsrf(routing);
    PasskeyLoginStart result =
        sessionService.startPasskeyLogin(
            request != null ? request.identifier() : null, extractRemoteIp(routing));
    boolean secure = isSecureRequest(routing, uriInfo);
    return Response.ok(new PasskeyLoginStartResponse(result.publicKey()))
        .cookie(
            buildPasskeyCookie(
                result.pendingCookieValue(),
                ZitadelSessionService.PASSKEY_CHALLENGE_MAX_AGE_SECONDS,
                secure))
        .build();
  }

  @POST
  @Path("/passkey/login/finish")
  @PermitAll
  @Consumes(MediaType.APPLICATION_JSON)
  public Response finishPasskeyLogin(
      PasskeyLoginFinishRequest request,
      @CookieParam(ZitadelSessionService.PASSKEY_COOKIE_NAME) String pendingCookie,
      @Context RoutingContext routing,
      @Context UriInfo uriInfo) {
    requireCsrf(routing);
    boolean secure = isSecureRequest(routing, uriInfo);
    try {
      AuthSessionResult result =
          sessionService.finishPasskeyLogin(
              pendingCookie,
              request != null ? request.credential() : null,
              extractRemoteIp(routing));
      return Response.ok(UserDTO.from(result.user()))
          .cookie(buildSessionCookie(result.cookieValue(), result.lifetimeSeconds(), secure))
          .cookie(buildPasskeyCookie("", 0, secure))
          .build();
    } catch (AppException e) {
      // A failed attempt consumes the challenge; the browser must start over. Malformed
      // credentials keep the cookie so a client bug does not force a new prompt.
      if ("invalid_credential".equals(e.code())) {
        throw e;
      }
      return Response.status(e.status())
          .entity(ErrorResponse.of(e.code(), e.getMessage()))
          .type(MediaType.APPLICATION_JSON)
          .cookie(buildPasskeyCookie("", 0, secure))
          .build();
    }
  }

  @POST
  @Path("/logout")
  @PermitAll
  public Response logout(
      @CookieParam(ZitadelSessionService.SESSION_COOKIE_NAME) String sessionCookie,
      @Context RoutingContext routing,
      @Context UriInfo uriInfo) {
    if ("zitadel".equals(appConfig.auth().mode())
        && sessionCookie != null
        && !sessionCookie.isBlank()
        && !authMechanism.isCsrfValid(routing)) {
      throw AppException.forbidden(
          "csrf_rejected", "Sicherheitsprüfung fehlgeschlagen. Bitte lade die Seite neu.");
    }
    sessionService.logout(sessionCookie);
    boolean secure = isSecureRequest(routing, uriInfo);
    return Response.noContent().cookie(buildSessionCookie("", 0, secure)).build();
  }

  /**
   * The session mechanism only enforces CSRF when a session cookie is present. Passkey login runs
   * before that, so it checks the header itself; the frontend always sends it.
   */
  private void requireCsrf(RoutingContext routing) {
    if (!authMechanism.isCsrfValid(routing)) {
      throw AppException.forbidden(
          "csrf_rejected", "Sicherheitsprüfung fehlgeschlagen. Bitte lade die Seite neu.");
    }
  }

  private String resolvePublicBaseUrl(RoutingContext routing, UriInfo uriInfo) {
    Optional<String> configured = appConfig.auth().publicUrl();
    if (configured != null && configured.isPresent() && !configured.get().isBlank()) {
      return configured.get().trim();
    }
    if (routing != null && routing.request() != null) {
      String proto = firstHeaderToken(routing.request().getHeader("X-Forwarded-Proto"));
      if (proto == null || proto.isBlank()) {
        proto = routing.request().scheme();
      }
      String host = firstHeaderToken(routing.request().getHeader("X-Forwarded-Host"));
      if (host == null || host.isBlank()) {
        host = routing.request().getHeader("Host");
      }
      if (proto != null && !proto.isBlank() && host != null && !host.isBlank()) {
        return proto.trim() + "://" + host.trim();
      }
    }
    if (uriInfo != null && uriInfo.getBaseUri() != null) {
      String base = uriInfo.getBaseUri().toString();
      while (base.endsWith("/")) {
        base = base.substring(0, base.length() - 1);
      }
      return base;
    }
    throw AppException.badRequest(
        "missing_public_url", "Öffentliche Basis-URL konnte nicht ermittelt werden");
  }

  private boolean isSecureRequest(RoutingContext routing, UriInfo uriInfo) {
    if (routing != null && routing.request() != null) {
      String forwardedProto = firstHeaderToken(routing.request().getHeader("X-Forwarded-Proto"));
      if ("https".equalsIgnoreCase(forwardedProto)) {
        return true;
      }
      if (routing.request().isSSL()) {
        return true;
      }
      String absoluteUri = routing.request().absoluteURI();
      if (absoluteUri != null && absoluteUri.toLowerCase(Locale.ROOT).startsWith("https://")) {
        return true;
      }
    }
    if (uriInfo != null
        && uriInfo.getRequestUri() != null
        && "https".equalsIgnoreCase(uriInfo.getRequestUri().getScheme())) {
      return true;
    }
    Optional<String> configured = appConfig.auth().publicUrl();
    return configured != null
        && configured
            .map(url -> url.trim().toLowerCase(Locale.ROOT).startsWith("https://"))
            .orElse(false);
  }

  private static NewCookie buildSessionCookie(String value, int maxAgeSeconds, boolean secure) {
    return new NewCookie.Builder(ZitadelSessionService.SESSION_COOKIE_NAME)
        .value(value)
        .path("/")
        .maxAge(maxAgeSeconds)
        .httpOnly(true)
        .sameSite(NewCookie.SameSite.LAX)
        .secure(secure)
        .build();
  }

  private static NewCookie buildIdpStateCookie(String value, int maxAgeSeconds, boolean secure) {
    return new NewCookie.Builder(ZitadelSessionService.IDP_STATE_COOKIE_NAME)
        .value(value)
        .path(IDP_COOKIE_PATH)
        .maxAge(maxAgeSeconds)
        .httpOnly(true)
        .sameSite(NewCookie.SameSite.LAX)
        .secure(secure)
        .build();
  }

  private static NewCookie buildPasskeyCookie(String value, int maxAgeSeconds, boolean secure) {
    return new NewCookie.Builder(ZitadelSessionService.PASSKEY_COOKIE_NAME)
        .value(value)
        .path(PASSKEY_COOKIE_PATH)
        .maxAge(maxAgeSeconds)
        .httpOnly(true)
        .sameSite(NewCookie.SameSite.STRICT)
        .secure(secure)
        .build();
  }

  private static String firstHeaderToken(String header) {
    if (header == null || header.isBlank()) {
      return null;
    }
    int comma = header.indexOf(',');
    return (comma >= 0 ? header.substring(0, comma) : header).trim();
  }

  private static String extractRemoteIp(RoutingContext routing) {
    if (routing == null || routing.request() == null || routing.request().remoteAddress() == null) {
      return "unknown";
    }
    String host = routing.request().remoteAddress().host();
    return (host == null || host.isBlank()) ? "unknown" : host;
  }
}
