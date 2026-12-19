package bar.app.user.entity;

public record UpdateUserRequest(
    String displayName, String email, String avatarColor, Boolean active) {}
