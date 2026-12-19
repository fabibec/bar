package bar.app.user.boundary;

import bar.app.common.AppException;
import bar.app.user.entity.ApproveUserRequest;
import bar.app.user.entity.DirectoryUserDTO;
import bar.app.user.entity.UpdateRolesRequest;
import bar.app.user.entity.UpdateUserRequest;
import bar.app.user.entity.UserDTO;
import bar.app.user.service.UserService;
import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.ws.rs.Consumes;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.PATCH;
import jakarta.ws.rs.POST;
import jakarta.ws.rs.PUT;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.PathParam;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.QueryParam;
import jakarta.ws.rs.core.MediaType;
import java.util.List;

@Path("/api/users")
@Produces(MediaType.APPLICATION_JSON)
@Consumes(MediaType.APPLICATION_JSON)
public class UserResourceBoundary {

  private final UserService userService;

  @Inject
  public UserResourceBoundary(UserService userService) {
    this.userService = userService;
  }

  @GET
  @Path("/directory")
  @RolesAllowed({"member", "kiosk", "treasurer", "admin"})
  public List<DirectoryUserDTO> directory() {
    return userService.listDirectoryUsers();
  }

  @GET
  @RolesAllowed({"admin", "treasurer"})
  public List<UserDTO> list(@QueryParam("role") String role) {
    return userService.listUsers(role);
  }

  @POST
  @Path("/{id}/approve")
  @RolesAllowed("admin")
  public UserDTO approve(@PathParam("id") Long id, ApproveUserRequest request) {
    List<String> extraRoles = request == null ? null : request.roles();
    return userService.approveUser(id, extraRoles);
  }

  @PUT
  @Path("/{id}/roles")
  @RolesAllowed("admin")
  public UserDTO updateRoles(@PathParam("id") Long id, UpdateRolesRequest request) {
    if (request == null) {
      throw AppException.badRequest("invalid_roles", "Request body with roles is required");
    }
    return userService.updateRoles(id, request.roles());
  }

  @PATCH
  @Path("/{id}")
  @RolesAllowed("admin")
  public UserDTO updateUser(@PathParam("id") Long id, UpdateUserRequest request) {
    return userService.updateUser(id, request);
  }
}
