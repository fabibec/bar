package bar.app.security;

import bar.app.common.AppException;
import bar.app.user.entity.AppUser;
import io.quarkus.security.identity.SecurityIdentity;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import org.eclipse.microprofile.jwt.JsonWebToken;

@ApplicationScoped
public class CurrentUserProvider {

  private final SecurityIdentity securityIdentity;

  @Inject
  public CurrentUserProvider(SecurityIdentity securityIdentity) {
    this.securityIdentity = securityIdentity;
  }

  public AppUser requireCurrentUser() {
    if (securityIdentity == null || securityIdentity.isAnonymous()) {
      throw AppException.unauthorized("unauthorized", "Anmeldung erforderlich");
    }

    AppUser user = resolveUser(securityIdentity);
    if (user == null) {
      throw AppException.unauthorized("user_not_found", "Angemeldeter Benutzer nicht gefunden");
    }
    if (!user.active) {
      throw AppException.forbidden("user_inactive", "Dieses Konto wurde deaktiviert");
    }
    return user;
  }

  public Long requireCurrentUserId() {
    return requireCurrentUser().id;
  }

  private static AppUser resolveUser(SecurityIdentity identity) {
    Object attr = identity.getAttribute(LocalRoleIdentityAugmentor.ATTR_APP_USER_ID);
    if (attr instanceof Long id && id > 0) {
      return AppUser.findById(id);
    }
    if (identity.getPrincipal() instanceof JsonWebToken jwt) {
      String sub = jwt.getSubject();
      if (sub != null && !sub.isBlank()) {
        return AppUser.findByOidcSub(sub);
      }
    }
    if (identity.getPrincipal() != null && identity.getPrincipal().getName() != null) {
      return AppUser.findByUsername(identity.getPrincipal().getName());
    }
    return null;
  }
}
