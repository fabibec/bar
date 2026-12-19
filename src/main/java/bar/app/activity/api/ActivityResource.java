package bar.app.activity.api;

import bar.app.activity.dto.ActivityLogDTO;
import bar.app.activity.service.ActivityService;
import bar.app.security.CurrentUserProvider;
import bar.app.user.entity.AppUser;
import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import java.util.List;

@Path("/api/activity")
@Produces(MediaType.APPLICATION_JSON)
public class ActivityResource {

  private final ActivityService activityService;
  private final CurrentUserProvider currentUserProvider;

  @Inject
  public ActivityResource(
      ActivityService activityService, CurrentUserProvider currentUserProvider) {
    this.activityService = activityService;
    this.currentUserProvider = currentUserProvider;
  }

  @GET
  @RolesAllowed({"member", "kiosk", "treasurer", "admin"})
  public List<ActivityLogDTO> list(
      @QueryParam("limit") String limit,
      @QueryParam("category") String category,
      @QueryParam("userId") String userId) {
    AppUser caller = currentUserProvider.requireCurrentUser();
    return activityService.list(caller, limit, category, userId);
  }
}
