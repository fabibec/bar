package bar.app.user.entity;

import java.util.List;

public record DevUserDTO(
    Long id, String username, String displayName, String avatarColor, List<String> roles) {

  public static DevUserDTO from(AppUser user) {
    List<String> sortedRoles =
        user.roles == null ? List.of() : user.roles.stream().sorted().toList();
    return new DevUserDTO(user.id, user.username, user.displayName, user.avatarColor, sortedRoles);
  }
}
