package bar.app.security;

import bar.app.common.AppConfig;
import bar.app.security.ZitadelClaimsExtractor.OidcClaims;
import bar.app.user.entity.AppUser;
import bar.app.user.service.UserService;
import io.quarkus.security.identity.AuthenticationRequestContext;
import io.quarkus.security.identity.SecurityIdentity;
import io.quarkus.security.identity.SecurityIdentityAugmentor;
import io.quarkus.security.runtime.QuarkusSecurityIdentity;
import io.smallrye.mutiny.Uni;
import io.smallrye.mutiny.infrastructure.Infrastructure;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import org.eclipse.microprofile.jwt.JsonWebToken;
import org.jboss.logging.Logger;

@ApplicationScoped
public class LocalRoleIdentityAugmentor implements SecurityIdentityAugmentor {

  public static final String ATTR_APP_USER_ID = "appUserId";

  private static final Logger LOG = Logger.getLogger(LocalRoleIdentityAugmentor.class);

  private final AppConfig appConfig;
  private final UserService userService;

  @Inject
  public LocalRoleIdentityAugmentor(AppConfig appConfig, UserService userService) {
    this.appConfig = appConfig;
    this.userService = userService;
  }

  @Override
  public Uni<SecurityIdentity> augment(
      SecurityIdentity identity, AuthenticationRequestContext context) {
    if (identity == null || identity.isAnonymous()) {
      return Uni.createFrom().item(identity);
    }
    if (!"zitadel".equals(appConfig.auth().mode())) {
      return Uni.createFrom().item(identity);
    }
    if (!(identity.getPrincipal() instanceof JsonWebToken jwt)) {
      return Uni.createFrom().item(identity);
    }

    OidcClaims claims = ZitadelClaimsExtractor.fromJwt(jwt);
    if (claims.sub() == null || claims.sub().isBlank()) {
      LOG.warn("oidc_missing_sub");
      return Uni.createFrom().item(stripRoles(identity));
    }

    return Uni.createFrom()
        .item(() -> {
          AppUser user = userService.findOrProvisionFromOidc(claims);
          return augmentIdentity(identity, user);
        })
        .runSubscriptionOn(Infrastructure.getDefaultWorkerPool());
  }

  public static SecurityIdentity augmentIdentity(SecurityIdentity identity, AppUser user) {
    QuarkusSecurityIdentity.Builder builder =
        QuarkusSecurityIdentity.builder()
            .setPrincipal(identity.getPrincipal())
            .setAnonymous(false)
            .addAttributes(identity.getAttributes())
            .addAttribute(ATTR_APP_USER_ID, user.id);

    if (identity.getCredentials() != null) {
      builder.addCredentials(identity.getCredentials());
    }
    if (user.active && user.roles != null) {
      builder.addRoles(user.roles);
    }
    return builder.build();
  }

  private static SecurityIdentity stripRoles(SecurityIdentity identity) {
    QuarkusSecurityIdentity.Builder builder =
        QuarkusSecurityIdentity.builder()
            .setPrincipal(identity.getPrincipal())
            .setAnonymous(false)
            .addAttributes(identity.getAttributes());
    if (identity.getCredentials() != null) {
      builder.addCredentials(identity.getCredentials());
    }
    return builder.build();
  }
}
