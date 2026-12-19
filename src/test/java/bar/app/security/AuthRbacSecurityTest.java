package bar.app.security;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import bar.app.common.AppConfig;
import bar.app.common.AppException;
import bar.app.config.ConfigDTO;
import bar.app.config.ConfigResource;
import bar.app.security.ZitadelClaimsExtractor.OidcClaims;
import bar.app.user.boundary.DevUsersResource;
import bar.app.user.entity.AppUser;
import bar.app.user.entity.Role;
import bar.app.user.service.UserService;
import io.quarkus.security.identity.SecurityIdentity;
import io.quarkus.security.runtime.QuarkusSecurityIdentity;
import jakarta.ws.rs.core.Response;
import java.lang.reflect.Proxy;
import java.util.List;
import java.util.Optional;
import java.util.Set;
import org.junit.jupiter.api.Test;

class AuthRbacSecurityTest {

  private static AppConfig stubConfig(String mode, String bootstrapAdminEmail) {
    return stubConfig(mode, bootstrapAdminEmail, null, null, null);
  }

  private static AppConfig stubConfig(
      String mode,
      String bootstrapAdminEmail,
      String serviceToken,
      String googleIdpId,
      String appleIdpId) {
    AppConfig.Auth auth =
        (AppConfig.Auth)
            Proxy.newProxyInstance(
                AppConfig.Auth.class.getClassLoader(),
                new Class<?>[] {AppConfig.Auth.class},
                (proxy, method, args) ->
                    switch (method.getName()) {
                      case "mode" -> mode;
                      case "zitadelIssuer" -> Optional.of("https://auth.example.org");
                      case "zitadelClientId" -> Optional.of("bar-web");
                      case "zitadelScope" ->
                          "openid profile email urn:zitadel:iam:org:project:roles";
                      case "bootstrapAdminEmail" -> Optional.ofNullable(bootstrapAdminEmail);
                      case "zitadelServiceToken" -> Optional.ofNullable(serviceToken);
                      case "zitadelOrgId" -> Optional.empty();
                      case "zitadelGoogleIdpId" -> Optional.ofNullable(googleIdpId);
                      case "zitadelAppleIdpId" -> Optional.ofNullable(appleIdpId);
                      case "publicUrl" -> Optional.empty();
                      case "sessionLifetimeSeconds" -> 604800;
                      default -> throw new UnsupportedOperationException(method.getName());
                    });
    return (AppConfig)
        Proxy.newProxyInstance(
            AppConfig.class.getClassLoader(),
            new Class<?>[] {AppConfig.class},
            (proxy, method, args) ->
                switch (method.getName()) {
                  case "auth" -> auth;
                  case "shelly" -> null;
                  case "mail" -> null;
                  case "barName" -> "Die Bar";
                  default -> throw new UnsupportedOperationException(method.getName());
                });
  }

  @Test
  void autoProvisionAssignsPendingForRegularUser() {
    OidcClaims claims =
        new OidcClaims("sub-123", "newuser", "new@example.org", "New User", Set.of("member"));
    Set<String> roles = UserService.determineInitialRoles(claims, Optional.of("boss@example.org"));
    assertEquals(Set.of(Role.PENDING.value()), roles);
  }

  @Test
  void autoProvisionAssignsBootstrapAdminWhenEmailMatchesCaseInsensitively() {
    OidcClaims claims = new OidcClaims("sub-1", "boss", "BOSS@Example.ORG", "Boss", Set.of());
    Set<String> roles = UserService.determineInitialRoles(claims, Optional.of("boss@example.org"));
    assertEquals(Role.BOOTSTRAP_ADMIN_ROLES, roles);
  }

  @Test
  void autoProvisionIgnoresBlankBootstrapEmail() {
    OidcClaims claims = new OidcClaims("sub-2", "anyone", "", "Anyone", Set.of());
    Set<String> roles = UserService.determineInitialRoles(claims, Optional.of("   "));
    assertEquals(Set.of(Role.PENDING.value()), roles);
  }

  @Test
  void autoProvisionAssignsBootstrapAdminWhenZitadelProjectRoleContainsAdmin() {
    OidcClaims claims = new OidcClaims("sub-3", "ops", "ops@example.org", "Ops", Set.of("admin"));
    Set<String> roles = UserService.determineInitialRoles(claims, Optional.empty());
    assertEquals(Role.BOOTSTRAP_ADMIN_ROLES, roles);
  }

  @Test
  void identityAugmentorReplacesExternalRolesStrictlyWithDbRoles() {
    SecurityIdentity external =
        QuarkusSecurityIdentity.builder()
            .setPrincipal(() -> "jwt-user")
            .addRole("admin")
            .addRole("treasurer")
            .build();

    AppUser dbUser = new AppUser();
    dbUser.id = 42L;
    dbUser.username = "alice";
    dbUser.active = true;
    dbUser.roles = Set.of("member");

    SecurityIdentity augmented = LocalRoleIdentityAugmentor.augmentIdentity(external, dbUser);
    assertFalse(augmented.isAnonymous());
    assertEquals(Set.of("member"), augmented.getRoles());
    assertFalse(augmented.hasRole("admin"));
    assertEquals(42L, augmented.<Long>getAttribute(LocalRoleIdentityAugmentor.ATTR_APP_USER_ID));
  }

  @Test
  void inactiveUserGetsZeroRoles() {
    SecurityIdentity external =
        QuarkusSecurityIdentity.builder()
            .setPrincipal(() -> "deactivated-user")
            .addRole("admin")
            .build();

    AppUser inactive = new AppUser();
    inactive.id = 99L;
    inactive.username = "bob";
    inactive.active = false;
    inactive.roles = Set.of("admin", "member");

    SecurityIdentity augmented = LocalRoleIdentityAugmentor.augmentIdentity(external, inactive);
    assertTrue(augmented.getRoles().isEmpty());
    assertEquals(99L, augmented.<Long>getAttribute(LocalRoleIdentityAugmentor.ATTR_APP_USER_ID));
  }

  @Test
  void lastAdminRoleRemovalIsRejectedWithConflict() {
    AppException ex =
        assertThrows(
            AppException.class,
            () ->
                UserService.resolveAndGuardUpdatedRoles(
                    Set.of("admin", "member"), true, List.of("member"), 1L));
    assertEquals(Response.Status.CONFLICT, ex.status());
    assertEquals("last_admin", ex.code());
  }

  @Test
  void adminRoleRemovalAllowedWhenAnotherActiveAdminExists() {
    Set<String> updated =
        UserService.resolveAndGuardUpdatedRoles(
            Set.of("admin", "member"), true, List.of("member"), 2L);
    assertEquals(Set.of("member"), updated);
  }

  @Test
  void pendingRoleIsStrippedWhenOtherRolesAreAssigned() {
    Set<String> updated =
        UserService.resolveAndGuardUpdatedRoles(
            Set.of("pending"), true, List.of("pending", "member", "treasurer"), 1L);
    assertEquals(Set.of("member", "treasurer"), updated);
  }

  @Test
  void lastAdminDeactivationIsRejectedWithConflict() {
    AppException ex =
        assertThrows(
            AppException.class,
            () -> UserService.guardAdminDeactivation(Set.of("admin"), true, false, 1L));
    assertEquals(Response.Status.CONFLICT, ex.status());
    assertEquals("last_admin", ex.code());
  }

  @Test
  void devUsersResourceReturns404InZitadelMode() {
    DevUsersResource resource = new DevUsersResource(stubConfig("zitadel", null), null);
    AppException ex = assertThrows(AppException.class, resource::listDevUsers);
    assertEquals(Response.Status.NOT_FOUND, ex.status());
  }

  @Test
  void configResourceExposesOnlyPublicFields() {
    ConfigResource withoutToken =
        new ConfigResource(stubConfig("zitadel", "secret-admin@example.org", null, "g-id", "a-id"));
    ConfigDTO dtoNoToken = withoutToken.getConfig();
    assertEquals("zitadel", dtoNoToken.authMode());
    assertEquals("https://auth.example.org", dtoNoToken.zitadelIssuer());
    assertEquals("bar-web", dtoNoToken.zitadelClientId());
    assertEquals(
        "openid profile email urn:zitadel:iam:org:project:roles", dtoNoToken.zitadelScope());
    assertEquals("Die Bar", dtoNoToken.barName());
    assertFalse(dtoNoToken.passwordLoginEnabled());
    assertFalse(dtoNoToken.registrationEnabled());
    assertFalse(dtoNoToken.googleLoginEnabled());
    assertFalse(dtoNoToken.appleLoginEnabled());

    ConfigResource full =
        new ConfigResource(
            stubConfig(
                "zitadel",
                "secret-admin@example.org",
                "super-secret-pat",
                "google-idp-999",
                "apple-idp-888"));
    ConfigDTO dtoFull = full.getConfig();
    assertTrue(dtoFull.passwordLoginEnabled());
    assertTrue(dtoFull.registrationEnabled());
    assertTrue(dtoFull.googleLoginEnabled());
    assertTrue(dtoFull.appleLoginEnabled());
    String serialized = dtoFull.toString();
    assertFalse(serialized.contains("super-secret-pat"));
    assertFalse(serialized.contains("google-idp-999"));
    assertFalse(serialized.contains("apple-idp-888"));
    assertFalse(serialized.contains("secret-admin@example.org"));

    ConfigResource devMode =
        new ConfigResource(
            stubConfig("dev", null, "super-secret-pat", "google-idp-999", "apple-idp-888"));
    ConfigDTO dtoDev = devMode.getConfig();
    assertFalse(dtoDev.passwordLoginEnabled());
    assertFalse(dtoDev.registrationEnabled());
    assertFalse(dtoDev.googleLoginEnabled());
    assertFalse(dtoDev.appleLoginEnabled());
  }

  @Test
  void approveComputesMemberPlusValidatedExtrasAndStripsPending() {
    Set<String> roles = UserService.computeApprovedRoles(List.of("pending", "smarthome"));
    assertEquals(Set.of("member", "smarthome"), roles);

    Set<String> defaultRoles = UserService.computeApprovedRoles(null);
    assertEquals(Set.of("member"), defaultRoles);

    assertThrows(AppException.class, () -> UserService.computeApprovedRoles(List.of("hacker")));
  }

  @Test
  void devIdentityBuildsActiveRolesAndClearsInactiveRoles() {
    AppUser active = new AppUser();
    active.id = 7L;
    active.username = "max";
    active.active = true;
    active.roles = Set.of("member");

    SecurityIdentity activeId = DevHttpAuthenticationMechanism.buildDevIdentity(active);
    assertEquals("max", activeId.getPrincipal().getName());
    assertEquals(7L, activeId.<Long>getAttribute(LocalRoleIdentityAugmentor.ATTR_APP_USER_ID));
    assertEquals(Set.of("member"), activeId.getRoles());

    AppUser inactive = new AppUser();
    inactive.id = 8L;
    inactive.username = "old";
    inactive.active = false;
    inactive.roles = Set.of("admin", "member");

    SecurityIdentity inactiveId = DevHttpAuthenticationMechanism.buildDevIdentity(inactive);
    assertTrue(inactiveId.getRoles().isEmpty());
  }

  @Test
  void drinkTargetRolesExcludePendingAndKiosk() {
    assertTrue(Role.DRINK_TARGET_ROLES.contains(Role.MEMBER.value()));
    assertTrue(Role.DRINK_TARGET_ROLES.contains(Role.TREASURER.value()));
    assertTrue(Role.DRINK_TARGET_ROLES.contains(Role.SMARTHOME.value()));
    assertTrue(Role.DRINK_TARGET_ROLES.contains(Role.ADMIN.value()));
    assertFalse(Role.DRINK_TARGET_ROLES.contains(Role.PENDING.value()));
    assertFalse(Role.DRINK_TARGET_ROLES.contains(Role.KIOSK.value()));
  }
}
