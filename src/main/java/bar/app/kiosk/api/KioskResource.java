package bar.app.kiosk.api;

import bar.app.kiosk.dto.VerifyPinRequest;
import bar.app.kiosk.dto.VerifyPinResponse;
import bar.app.kiosk.service.KioskPinService;
import bar.app.security.CurrentUserProvider;
import io.vertx.ext.web.RoutingContext;
import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.Context;
import jakarta.ws.rs.core.MediaType;

@Path("/api/kiosk")
@Produces(MediaType.APPLICATION_JSON)
@Consumes(MediaType.APPLICATION_JSON)
public class KioskResource {

  private final KioskPinService kioskPinService;
  private final CurrentUserProvider currentUserProvider;

  @Inject
  public KioskResource(KioskPinService kioskPinService, CurrentUserProvider currentUserProvider) {
    this.kioskPinService = kioskPinService;
    this.currentUserProvider = currentUserProvider;
  }

  @POST
  @Path("/verify-pin")
  @RolesAllowed({"kiosk", "member", "admin"})
  public VerifyPinResponse verifyPin(VerifyPinRequest request, @Context RoutingContext routing) {
    Long userId = currentUserProvider.requireCurrentUserId();
    String clientIp = extractRemoteIp(routing);
    String pin = request == null ? null : request.pin();
    return kioskPinService.verify(pin, userId, clientIp);
  }

  private static String extractRemoteIp(RoutingContext routing) {
    if (routing == null || routing.request() == null || routing.request().remoteAddress() == null) {
      return "unknown";
    }
    String host = routing.request().remoteAddress().host();
    return (host == null || host.isBlank()) ? "unknown" : host;
  }
}
