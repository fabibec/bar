package bar.app.user.entity;

public record DirectoryUserDTO(Long id, String displayName, String avatarColor) {

  public static DirectoryUserDTO from(AppUser user) {
    return new DirectoryUserDTO(user.id, user.displayName, user.avatarColor);
  }
}
