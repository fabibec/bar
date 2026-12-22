package bar.app.security;

import bar.app.security.ZitadelSessionClient.PasskeyRegistrationStart;
import io.quarkus.security.Authenticated;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.DELETE;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import jakarta.ws.rs.core.Response;
import java.util.List;
import tools.jackson.databind.JsonNode;

/** Passkey management for the signed-in user. CSRF is enforced by the session mechanism. */
@Path("/api/auth/passkeys")
@Produces(MediaType.APPLICATION_JSON)
@Authenticated
public class PasskeyResource {

  public record PasskeyDTO(String id, String name) {}

  public record RegistrationStartResponse(String passkeyId, JsonNode publicKey) {}

  public record RegistrationFinishRequest(String passkeyId, String name, JsonNode credential) {
    @Override
    public String toString() {
      return "RegistrationFinishRequest[passkeyId=" + passkeyId + ", credential=<redacted>]";
    }
  }

  private final PasskeyService passkeyService;
  private final CurrentUserProvider currentUser;

  @Inject
  public PasskeyResource(PasskeyService passkeyService, CurrentUserProvider currentUser) {
    this.passkeyService = passkeyService;
    this.currentUser = currentUser;
  }

  @GET
  public List<PasskeyDTO> list() {
    return passkeyService.list(currentUser.requireCurrentUser()).stream()
        .map(pk -> new PasskeyDTO(pk.id(), pk.name() != null ? pk.name() : Passkeys.DEFAULT_NAME))
        .toList();
  }

  @POST
  @Path("/register/start")
  public RegistrationStartResponse startRegistration() {
    PasskeyRegistrationStart started =
        passkeyService.startRegistration(currentUser.requireCurrentUser());
    return new RegistrationStartResponse(started.passkeyId(), started.publicKey());
  }

  @POST
  @Path("/register/finish")
  @Consumes(MediaType.APPLICATION_JSON)
  public Response finishRegistration(RegistrationFinishRequest request) {
    RegistrationFinishRequest body =
        request != null ? request : new RegistrationFinishRequest(null, null, null);
    passkeyService.finishRegistration(
        currentUser.requireCurrentUser(), body.passkeyId(), body.name(), body.credential());
    return Response.noContent().build();
  }

  @DELETE
  @Path("/{passkeyId}")
  public Response remove(@PathParam("passkeyId") String passkeyId) {
    passkeyService.remove(currentUser.requireCurrentUser(), passkeyId);
    return Response.noContent().build();
  }
}
