package bar.app.user.boundary;

import bar.app.user.entity.UserDTO;
import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import jakarta.ws.rs.*;
import jakarta.ws.rs.core.MediaType;
import org.eclipse.microprofile.config.inject.ConfigProperty;
import org.keycloak.admin.client.Keycloak;
import org.keycloak.representations.idm.RoleRepresentation;
import org.keycloak.representations.idm.UserRepresentation;

import java.util.List;
import java.util.stream.Collectors;

@Path("/api/users")
@Produces(MediaType.APPLICATION_JSON)
@Consumes(MediaType.APPLICATION_JSON)
@RolesAllowed("admin")
public class UserResourceBoundary {

    @Inject
    Keycloak keycloak;

    @ConfigProperty(name = "quarkus.keycloak.admin-client.realm")
    String realmName;

    @GET
    public List<UserDTO> listUsers(@QueryParam("role") String roleName) {
        List<UserRepresentation> users;

        if (roleName != null && !roleName.isEmpty()) {
            users = keycloak.realm(realmName).roles().get(roleName).getUserMembers();
        } else {
            users = keycloak.realm(realmName).users().list();
        }

        return users.stream()
                .map(u -> new UserDTO(
                        u.getId(),
                        u.getUsername(),
                        u.getEmail(),
                        u.getFirstName(),
                        u.getLastName(),
                        getUserRoles(u.getId())
                ))
                .collect(Collectors.toList());
    }

    @POST
    @Path("/{userId}/roles/{roleName}")
    public void assignRole(@PathParam("userId") String userId, @PathParam("roleName") String roleName) {
        // Now roleName is a clean, quote-free string like "admin"
        RoleRepresentation role = keycloak.realm(realmName).roles().get(roleName).toRepresentation();
        keycloak.realm(realmName).users().get(userId).roles().realmLevel().add(List.of(role));
    }

    @DELETE
    @Path("/{userId}/roles/{roleName}")
    public void removeRole(@PathParam("userId") String userId, @PathParam("roleName") String roleName) {
        RoleRepresentation role = keycloak.realm(realmName).roles().get(roleName).toRepresentation();
        keycloak.realm(realmName).users().get(userId).roles().realmLevel().remove(List.of(role));
    }

    private List<String> getUserRoles(String userId) {
        return keycloak.realm(realmName).users().get(userId).roles().realmLevel().listAll().stream()
                .map(RoleRepresentation::getName)
                .collect(Collectors.toList());
    }
}
