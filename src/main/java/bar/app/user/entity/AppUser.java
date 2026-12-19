package bar.app.user.entity;

import io.quarkus.hibernate.orm.panache.PanacheEntityBase;
import jakarta.persistence.CollectionTable;
import jakarta.persistence.Column;
import jakarta.persistence.ElementCollection;
import jakarta.persistence.Entity;
import jakarta.persistence.FetchType;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.Table;
import java.time.Instant;
import java.util.LinkedHashSet;
import java.util.Set;

@Entity
@Table(name = "app_user")
public class AppUser extends PanacheEntityBase {

  @Id
  @GeneratedValue(strategy = GenerationType.IDENTITY)
  public Long id;

  @Column(name = "oidc_sub", unique = true)
  public String oidcSub;

  @Column(name = "username", unique = true, nullable = false)
  public String username;

  @Column(name = "display_name", nullable = false)
  public String displayName;

  @Column(name = "email")
  public String email;

  @Column(name = "avatar_color", nullable = false)
  public String avatarColor = "#3B82F6";

  @Column(name = "active", nullable = false)
  public boolean active = true;

  @Column(name = "created_at", nullable = false)
  public Instant createdAt = Instant.now();

  @ElementCollection(fetch = FetchType.EAGER)
  @CollectionTable(name = "app_user_role", joinColumns = @JoinColumn(name = "user_id"))
  @Column(name = "role", nullable = false)
  public Set<String> roles = new LinkedHashSet<>();

  public static AppUser findByOidcSub(String sub) {
    if (sub == null || sub.isBlank()) {
      return null;
    }
    return find("oidcSub", sub).firstResult();
  }

  public static AppUser findByUsername(String username) {
    if (username == null || username.isBlank()) {
      return null;
    }
    return find("username", username).firstResult();
  }

  public static long countActiveAdmins() {
    return getEntityManager()
        .createQuery(
            "SELECT COUNT(DISTINCT u) FROM AppUser u JOIN u.roles r "
                + "WHERE u.active = true AND r = :role",
            Long.class)
        .setParameter("role", Role.ADMIN.value())
        .getSingleResult();
  }

  public boolean hasRole(Role role) {
    return roles != null && roles.contains(role.value());
  }

  public boolean hasAnyRole(Set<String> targetRoles) {
    if (roles == null || targetRoles == null) {
      return false;
    }
    for (String role : roles) {
      if (targetRoles.contains(role)) {
        return true;
      }
    }
    return false;
  }
}
