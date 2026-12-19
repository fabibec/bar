package bar.app.user.entity;

import java.time.Instant;
import java.util.List;

public record UserDTO(
    Long id,
    String username,
    String displayName,
    String email,
    String avatarColor,
    boolean active,
    List<String> roles,
    Instant createdAt) {

  public static UserDTO from(AppUser user) {
    List<String> sortedRoles =
        user.roles == null ? List.of() : user.roles.stream().sorted().toList();
    return new UserDTO(
        user.id,
        user.username,
        user.displayName,
        user.email,
        user.avatarColor,
        user.active,
        sortedRoles,
        user.createdAt);
  }
}
