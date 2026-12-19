package bar.app.settings;

import bar.app.security.CurrentUserProvider;
import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;

@Path("/api/settings")
@Produces(MediaType.APPLICATION_JSON)
@Consumes(MediaType.APPLICATION_JSON)
public class BarSettingsResource {

  private final BarSettingsService settingsService;
  private final CurrentUserProvider currentUserProvider;

  @Inject
  public BarSettingsResource(
      BarSettingsService settingsService, CurrentUserProvider currentUserProvider) {
    this.settingsService = settingsService;
    this.currentUserProvider = currentUserProvider;
  }

  @GET
  @RolesAllowed({"treasurer", "admin"})
  public BarSettingsDTO getSettings() {
    return settingsService.getSettings();
  }

  @PUT
  @RolesAllowed("admin")
  public BarSettingsDTO updateSettings(UpdateBarSettingsRequest request) {
    Long actorId = currentUserProvider.requireCurrentUserId();
    return settingsService.updateSettings(request, actorId);
  }
}
