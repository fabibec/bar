package bar.app.user.boundary;

import bar.app.common.AppConfig;
import bar.app.common.AppException;
import bar.app.user.entity.DevUserDTO;
import bar.app.user.service.UserService;
import jakarta.annotation.security.PermitAll;
import jakarta.inject.Inject;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import java.util.List;

@Path("/api/dev/users")
@Produces(MediaType.APPLICATION_JSON)
public class DevUsersResource {

  private final AppConfig appConfig;
  private final UserService userService;

  @Inject
  public DevUsersResource(AppConfig appConfig, UserService userService) {
    this.appConfig = appConfig;
    this.userService = userService;
  }

  @GET
  @PermitAll
  public List<DevUserDTO> listDevUsers() {
    if (!"dev".equals(appConfig.auth().mode())) {
      throw AppException.notFound("not_found", "Dev-Benutzer-Endpunkt ist deaktiviert");
    }
    return userService.listDevUsers();
  }
}
