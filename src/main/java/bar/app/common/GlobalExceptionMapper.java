package bar.app.common;

import io.quarkus.security.ForbiddenException;
import io.quarkus.security.UnauthorizedException;
import io.vertx.core.http.HttpMethod;
import io.vertx.ext.web.RoutingContext;
import jakarta.validation.ConstraintViolationException;
import jakarta.ws.rs.NotFoundException;
import jakarta.ws.rs.WebApplicationException;
import jakarta.ws.rs.core.Context;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import jakarta.ws.rs.ext.ExceptionMapper;
import jakarta.ws.rs.ext.Provider;
import java.util.stream.Collectors;
import org.jboss.logging.Logger;
import org.jboss.resteasy.reactive.server.spi.AsyncExceptionMapperContext;
import org.jboss.resteasy.reactive.server.spi.ResteasyReactiveAsyncExceptionMapper;

// ExceptionMapper is redundant for javac (the async mapper extends it), but Quarkus discovers
// exception mappers at build time via directly declared interfaces. Removing it unregisters
// this mapper and turns 401/403/404 responses into 500s.
@SuppressWarnings("unused")
@Provider
public class GlobalExceptionMapper
    implements ExceptionMapper<Throwable>, ResteasyReactiveAsyncExceptionMapper<Throwable> {

  private static final Logger LOG = Logger.getLogger(GlobalExceptionMapper.class);

  @Context RoutingContext routingContext;

  @Override
  public void asyncResponse(Throwable ex, AsyncExceptionMapperContext ctx) {
    if (shouldRerouteToSpa(ex)) {
      String path = resolveRequestPath();
      LOG.debugf("SPA fallback rerouting path=%s to /index.html", path);
      // Suspend RESTEasy Reactive so ResponseWriterHandler does not end the response
      // while Vert.x reroutes to the static SPA index.html handler.
      ctx.suspend();
      routingContext.reroute("/index.html");
      return;
    }
    ctx.setResponse(toResponse(ex));
  }

  @Override
  public Response toResponse(Throwable ex) {
    if (ex instanceof NotFoundException) {
      if (shouldRerouteToSpa(ex)) {
        String path = resolveRequestPath();
        LOG.debugf("SPA fallback rerouting path=%s to /index.html", path);
        routingContext.reroute("/index.html");
        return null;
      }
      return json(Response.Status.NOT_FOUND, "http_404", "Not Found");
    }

    if (ex instanceof AppException appEx) {
      if (appEx.status().getFamily() == Response.Status.Family.SERVER_ERROR) {
        LOG.errorf(appEx, "Application error code=%s", appEx.code());
      } else {
        LOG.debugf("Client error status=%d code=%s", appEx.status().getStatusCode(), appEx.code());
      }
      return json(appEx.status(), appEx.code(), appEx.getMessage());
    }

    if (ex instanceof ConstraintViolationException cve) {
      String message =
          cve.getConstraintViolations().stream()
              .map(v -> v.getPropertyPath() + ": " + v.getMessage())
              .collect(Collectors.joining("; "));
      return json(Response.Status.BAD_REQUEST, "validation_error", message);
    }

    if (ex instanceof UnauthorizedException) {
      return json(Response.Status.UNAUTHORIZED, "unauthorized", "Authentication required");
    }

    if (ex instanceof ForbiddenException) {
      return json(Response.Status.FORBIDDEN, "forbidden", "Insufficient permissions");
    }

    if (ex instanceof WebApplicationException wae) {
      int statusCode = wae.getResponse() != null ? wae.getResponse().getStatus() : 500;
      Response.Status status = Response.Status.fromStatusCode(statusCode);
      if (status == null) {
        status = Response.Status.INTERNAL_SERVER_ERROR;
      }
      String code = statusCode >= 500 ? "internal_error" : "http_" + statusCode;
      String msg =
          statusCode >= 500
              ? "Internal server error"
              : (wae.getMessage() != null ? wae.getMessage() : status.getReasonPhrase());
      if (statusCode >= 500) {
        LOG.errorf(wae, "Unhandled WebApplicationException status=%d", statusCode);
      }
      return json(status, code, msg);
    }

    LOG.errorf(ex, "Unhandled exception");
    return json(Response.Status.INTERNAL_SERVER_ERROR, "internal_error", "Internal server error");
  }

  private boolean shouldRerouteToSpa(Throwable ex) {
    if (!(ex instanceof NotFoundException) || routingContext == null) {
      return false;
    }
    String path = resolveRequestPath();
    if (isApiOrInternalPath(path)) {
      return false;
    }
    return isReroutableMethod();
  }

  private String resolveRequestPath() {
    if (routingContext == null) {
      return null;
    }
    String normalized = routingContext.normalizedPath();
    if (normalized != null) {
      return normalized;
    }
    return routingContext.request() != null ? routingContext.request().path() : null;
  }

  private boolean isReroutableMethod() {
    if (routingContext == null || routingContext.request() == null) {
      return false;
    }
    HttpMethod method = routingContext.request().method();
    return method == HttpMethod.GET || method == HttpMethod.HEAD;
  }

  private static boolean isApiOrInternalPath(String path) {
    if (path == null) {
      return true;
    }
    return path.equals("/api")
        || path.startsWith("/api/")
        || path.equals("/ws")
        || path.startsWith("/ws/")
        || path.equals("/q")
        || path.startsWith("/q/");
  }

  private static Response json(Response.Status status, String code, String message) {
    return Response.status(status)
        .type(MediaType.APPLICATION_JSON)
        .entity(ErrorResponse.of(code, message))
        .build();
  }
}
