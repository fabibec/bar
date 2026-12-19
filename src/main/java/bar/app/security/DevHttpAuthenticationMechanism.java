package bar.app.security;

import bar.app.common.AppConfig;
import bar.app.common.AppException;
import bar.app.user.entity.AppUser;
import bar.app.user.entity.UserValidation;
import bar.app.user.service.UserService;
import io.quarkus.security.identity.IdentityProviderManager;
import io.quarkus.security.identity.SecurityIdentity;
import io.quarkus.security.identity.request.AuthenticationRequest;
import io.quarkus.security.runtime.QuarkusSecurityIdentity;
import io.quarkus.vertx.http.runtime.security.ChallengeData;
import io.quarkus.vertx.http.runtime.security.HttpAuthenticationMechanism;
import io.smallrye.mutiny.Uni;
import io.smallrye.mutiny.infrastructure.Infrastructure;
import io.vertx.ext.web.RoutingContext;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.util.Set;
import org.jboss.logging.Logger;

@ApplicationScoped
public class DevHttpAuthenticationMechanism implements HttpAuthenticationMechanism {

  public static final String DEV_USER_HEADER = "X-Dev-User-Id";
  public static final String DEV_USER_QUERY_PARAM = "devUserId";

  private static final Logger LOG = Logger.getLogger(DevHttpAuthenticationMechanism.class);

  private final AppConfig appConfig;
  private final UserService userService;

  @Inject
  public DevHttpAuthenticationMechanism(AppConfig appConfig, UserService userService) {
    this.appConfig = appConfig;
    this.userService = userService;
  }

  @Override
  public Uni<SecurityIdentity> authenticate(
      RoutingContext context, IdentityProviderManager identityProviderManager) {
    if (!"dev".equals(appConfig.auth().mode())) {
      return Uni.createFrom().nullItem();
    }

    String rawUserId = extractRawDevUserId(context);
    if (rawUserId == null || rawUserId.isEmpty()) {
      return Uni.createFrom().nullItem();
    }

    final Long userId;
    try {
      userId = UserValidation.parsePositiveUserId(rawUserId);
    } catch (AppException ex) {
      LOG.warnf("dev_auth_invalid_user_id code=%s", ex.code());
      return Uni.createFrom().nullItem();
    }

    return Uni.createFrom()
        .item(() -> {
          AppUser user = userService.findById(userId);
          if (user == null) {
            LOG.debugf("dev_auth_user_not_found userId=%d", userId);
            return null;
          }
          return buildDevIdentity(user);
        })
        .runSubscriptionOn(Infrastructure.getDefaultWorkerPool());
  }

  @Override
  public Uni<ChallengeData> getChallenge(RoutingContext context) {
    if (!"dev".equals(appConfig.auth().mode())) {
      return Uni.createFrom().nullItem();
    }
    return Uni.createFrom().item(new ChallengeData(401, null, null));
  }

  @Override
  public Set<Class<? extends AuthenticationRequest>> getCredentialTypes() {
    return Set.of();
  }

  public static SecurityIdentity buildDevIdentity(AppUser user) {
    QuarkusSecurityIdentity.Builder builder =
        QuarkusSecurityIdentity.builder()
            .setPrincipal(() -> user.username)
            .setAnonymous(false)
            .addAttribute(LocalRoleIdentityAugmentor.ATTR_APP_USER_ID, user.id);
    if (user.active && user.roles != null) {
      builder.addRoles(user.roles);
    }
    return builder.build();
  }

  private static String extractRawDevUserId(RoutingContext context) {
    String header = context.request().getHeader(DEV_USER_HEADER);
    if (header != null && !header.isEmpty()) {
      return header;
    }
    String path = context.normalizedPath();
    if (path != null && path.startsWith("/ws/")) {
      return context.request().getParam(DEV_USER_QUERY_PARAM);
    }
    return null;
  }
}
