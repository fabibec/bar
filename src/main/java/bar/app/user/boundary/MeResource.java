package bar.app.user.boundary;

import bar.app.security.CurrentUserProvider;
import bar.app.user.entity.UserDTO;
import io.quarkus.security.Authenticated;
import jakarta.inject.Inject;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;

@Path("/api/me")
@Produces(MediaType.APPLICATION_JSON)
public class MeResource {

  private final CurrentUserProvider currentUserProvider;

  @Inject
  public MeResource(CurrentUserProvider currentUserProvider) {
    this.currentUserProvider = currentUserProvider;
  }

  @GET
  @Authenticated
  public UserDTO me() {
    return UserDTO.from(currentUserProvider.requireCurrentUser());
  }
}
