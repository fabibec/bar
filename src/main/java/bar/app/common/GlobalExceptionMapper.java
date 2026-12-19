package bar.app.common;

import io.quarkus.security.ForbiddenException;
import io.quarkus.security.UnauthorizedException;
import jakarta.validation.ConstraintViolationException;
import jakarta.ws.rs.WebApplicationException;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import jakarta.ws.rs.ext.ExceptionMapper;
import jakarta.ws.rs.ext.Provider;
import java.util.stream.Collectors;
import org.jboss.logging.Logger;

@Provider
public class GlobalExceptionMapper implements ExceptionMapper<Throwable> {

  private static final Logger LOG = Logger.getLogger(GlobalExceptionMapper.class);

  @Override
  public Response toResponse(Throwable ex) {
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

  private static Response json(Response.Status status, String code, String message) {
    return Response.status(status)
        .type(MediaType.APPLICATION_JSON)
        .entity(ErrorResponse.of(code, message))
        .build();
  }
}
