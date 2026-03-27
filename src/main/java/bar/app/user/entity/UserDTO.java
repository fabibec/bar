package bar.app.user.entity;

import java.util.List;

public record UserDTO(
    String id,
    String username,
    String email,
    String firstName,
    String lastName,
    List<String> roles
) {}
