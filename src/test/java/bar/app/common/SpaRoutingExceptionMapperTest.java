package bar.app.common;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import io.quarkus.security.ForbiddenException;
import io.quarkus.security.UnauthorizedException;
import io.vertx.core.http.HttpMethod;
import io.vertx.core.http.HttpServerRequest;
import io.vertx.ext.web.RoutingContext;
import jakarta.ws.rs.NotFoundException;
import jakarta.ws.rs.WebApplicationException;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import java.lang.reflect.Proxy;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

class SpaRoutingExceptionMapperTest {

  private static final class RecordingContext {
    final List<String> reroutedPaths = new ArrayList<>();
    final RoutingContext routingContext;

    RecordingContext(String normalizedPath, String rawPath, HttpMethod method) {
      HttpServerRequest request =
          (HttpServerRequest)
              Proxy.newProxyInstance(
                  HttpServerRequest.class.getClassLoader(),
                  new Class<?>[] {HttpServerRequest.class},
                  (proxy, m, args) ->
                      switch (m.getName()) {
                        case "path" -> rawPath;
                        case "method" -> method;
                        default -> null;
                      });
      this.routingContext =
          (RoutingContext)
              Proxy.newProxyInstance(
                  RoutingContext.class.getClassLoader(),
                  new Class<?>[] {RoutingContext.class},
                  (proxy, m, args) ->
                      switch (m.getName()) {
                        case "normalizedPath" -> normalizedPath;
                        case "request" -> request;
                        case "reroute" -> {
                          if (args.length == 1 && args[0] instanceof String target) {
                            reroutedPaths.add(target);
                          } else if (args.length == 2 && args[1] instanceof String target) {
                            reroutedPaths.add(target);
                          }
                          yield null;
                        }
                        default -> null;
                      });
    }
  }

  private GlobalExceptionMapper mapperWith(RecordingContext ctx) {
    GlobalExceptionMapper mapper = new GlobalExceptionMapper();
    mapper.routingContext = ctx != null ? ctx.routingContext : null;
    return mapper;
  }

  @ParameterizedTest
  @ValueSource(strings = {"/api/foo", "/api", "/ws/x", "/q/health", "/q", "/ws"})
  void apiAndInternalPathsReturnJson404(String path) {
    RecordingContext ctx = new RecordingContext(path, path, HttpMethod.GET);
    GlobalExceptionMapper mapper = mapperWith(ctx);

    Response response = mapper.toResponse(new NotFoundException("missing route"));

    assertNotNull(response);
    assertEquals(404, response.getStatus());
    assertEquals(MediaType.APPLICATION_JSON_TYPE, response.getMediaType());
    ErrorResponse body = (ErrorResponse) response.getEntity();
    assertEquals("http_404", body.error().code());
    assertEquals("Nicht gefunden", body.error().message());
    assertTrue(ctx.reroutedPaths.isEmpty());
  }

  @Test
  void normalizedTraversalToApiPathReturnsJson404() {
    RecordingContext ctx =
        new RecordingContext("/api/secret", "/kiosk/../api/secret", HttpMethod.GET);
    GlobalExceptionMapper mapper = mapperWith(ctx);

    Response response = mapper.toResponse(new NotFoundException());

    assertNotNull(response);
    assertEquals(404, response.getStatus());
    assertTrue(ctx.reroutedPaths.isEmpty());
  }

  @ParameterizedTest
  @ValueSource(strings = {"/login", "/kiosk", "/drinks", "/admin", "/auth/callback", "/apiv2"})
  void nonApiGetPathsRerouteToIndexHtml(String path) {
    RecordingContext ctx = new RecordingContext(path, path, HttpMethod.GET);
    GlobalExceptionMapper mapper = mapperWith(ctx);

    Response response = mapper.toResponse(new NotFoundException());

    assertNull(response);
    assertEquals(List.of("/index.html"), ctx.reroutedPaths);
  }

  @Test
  void nonApiHeadPathReroutesToIndexHtml() {
    RecordingContext ctx = new RecordingContext("/kiosk", "/kiosk", HttpMethod.HEAD);
    GlobalExceptionMapper mapper = mapperWith(ctx);

    Response response = mapper.toResponse(new NotFoundException());

    assertNull(response);
    assertEquals(List.of("/index.html"), ctx.reroutedPaths);
  }

  @Test
  void fallsBackToRequestPathWhenNormalizedPathIsNull() {
    RecordingContext ctx = new RecordingContext(null, "/auth/callback", HttpMethod.GET);
    GlobalExceptionMapper mapper = mapperWith(ctx);

    Response response = mapper.toResponse(new NotFoundException());

    assertNull(response);
    assertEquals(List.of("/index.html"), ctx.reroutedPaths);
  }

  @Test
  void nonApiPostPathReturnsJson404InsteadOfReroute() {
    RecordingContext ctx = new RecordingContext("/kiosk", "/kiosk", HttpMethod.POST);
    GlobalExceptionMapper mapper = mapperWith(ctx);

    Response response = mapper.toResponse(new NotFoundException());

    assertNotNull(response);
    assertEquals(404, response.getStatus());
    assertTrue(ctx.reroutedPaths.isEmpty());
  }

  @Test
  void nullRoutingContextReturnsJson404WithoutNpe() {
    GlobalExceptionMapper mapper = mapperWith(null);

    Response response = mapper.toResponse(new NotFoundException());

    assertNotNull(response);
    assertEquals(404, response.getStatus());
    ErrorResponse body = (ErrorResponse) response.getEntity();
    assertEquals("http_404", body.error().code());
    assertEquals("Nicht gefunden", body.error().message());
  }

  @Test
  void handlesAppExceptionUnchanged() {
    GlobalExceptionMapper mapper = mapperWith(null);

    Response response = mapper.toResponse(AppException.badRequest("invalid_user_id", "Bad id"));

    assertEquals(400, response.getStatus());
    assertEquals(MediaType.APPLICATION_JSON_TYPE, response.getMediaType());
    ErrorResponse body = (ErrorResponse) response.getEntity();
    assertEquals("invalid_user_id", body.error().code());
    assertEquals("Bad id", body.error().message());
  }

  @Test
  void handlesUnauthorizedAndForbiddenUnchanged() {
    GlobalExceptionMapper mapper = mapperWith(null);

    Response unauth = mapper.toResponse(new UnauthorizedException());
    assertEquals(401, unauth.getStatus());
    assertEquals("unauthorized", ((ErrorResponse) unauth.getEntity()).error().code());

    Response forbidden = mapper.toResponse(new ForbiddenException());
    assertEquals(403, forbidden.getStatus());
    assertEquals("forbidden", ((ErrorResponse) forbidden.getEntity()).error().code());
  }

  @Test
  void handlesOtherWebApplicationExceptionAndUnexpectedErrorUnchanged() {
    GlobalExceptionMapper mapper = mapperWith(null);

    Response methodNotAllowed = mapper.toResponse(new WebApplicationException("nope", 405));
    assertEquals(405, methodNotAllowed.getStatus());
    assertEquals("http_405", ((ErrorResponse) methodNotAllowed.getEntity()).error().code());

    Response internal = mapper.toResponse(new RuntimeException("secret-db-password"));
    assertEquals(500, internal.getStatus());
    ErrorResponse body = (ErrorResponse) internal.getEntity();
    assertEquals("internal_error", body.error().code());
    assertFalse(body.error().message().contains("secret-db-password"));
  }
}
