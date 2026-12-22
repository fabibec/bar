package bar.app.user.service;

import bar.app.activity.entity.ActivityCategory;
import bar.app.activity.entity.ActivitySource;
import bar.app.activity.service.ActivityService;
import bar.app.common.AppConfig;
import bar.app.common.AppException;
import bar.app.security.ZitadelClaimsExtractor.OidcClaims;
import bar.app.user.entity.AppUser;
import bar.app.user.entity.DevUserDTO;
import bar.app.user.entity.DirectoryUserDTO;
import bar.app.user.entity.Role;
import bar.app.user.entity.UpdateUserRequest;
import bar.app.user.entity.UserDTO;
import bar.app.user.entity.UserValidation;
import io.quarkus.panache.common.Sort;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.context.control.ActivateRequestContext;
import jakarta.inject.Inject;
import jakarta.transaction.Transactional;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Collections;
import java.util.HexFormat;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.Set;
import org.jboss.logging.Logger;

@ApplicationScoped
public class UserService {

  private static final Logger LOG = Logger.getLogger(UserService.class);

  private static final List<String> AVATAR_PALETTE =
      List.of("#3B82F6", "#10B981", "#F59E0B", "#EF4444", "#8B5CF6", "#EC4899", "#06B6D4");

  private final AppConfig appConfig;
  private final ActivityService activityService;

  @Inject
  public UserService(AppConfig appConfig, ActivityService activityService) {
    this.appConfig = appConfig;
    this.activityService = activityService;
  }

  public List<UserDTO> listUsers(String roleFilter) {
    Role parsedRole = null;
    if (roleFilter != null && !roleFilter.isBlank()) {
      parsedRole = Role.fromString(roleFilter);
    }
    List<AppUser> users = AppUser.listAll(Sort.by("id"));
    Role finalRole = parsedRole;
    return users.stream()
        .filter(u -> finalRole == null || u.hasRole(finalRole))
        .map(UserDTO::from)
        .toList();
  }

  public List<DirectoryUserDTO> listDirectoryUsers() {
    List<AppUser> users = AppUser.listAll(Sort.by("displayName", "id"));
    return users.stream()
        .filter(u -> u.active && u.hasAnyRole(Role.DRINK_TARGET_ROLES))
        .map(DirectoryUserDTO::from)
        .toList();
  }

  public List<DevUserDTO> listDevUsers() {
    List<AppUser> users = AppUser.listAll(Sort.by("id"));
    return users.stream().map(DevUserDTO::from).toList();
  }

  @ActivateRequestContext
  @Transactional
  public AppUser findById(Long id) {
    if (id == null || id <= 0) {
      return null;
    }
    return AppUser.findById(id);
  }

  @Transactional
  public UserDTO approveUser(Long id, List<String> extraRoles) {
    UserValidation.requirePositiveUserId(id);
    AppUser user = requireUser(id);
    Set<String> approvedRoles = computeApprovedRoles(extraRoles);
    user.roles = new LinkedHashSet<>(approvedRoles);
    user.persist();
    activityService.record(
        ActivityCategory.USER.name(),
        "APPROVED",
        null,
        user.id,
        "Benutzer freigegeben: " + user.displayName,
        ActivitySource.APP.name(),
        null);
    LOG.infof("user_approved userId=%d roleCount=%d", user.id, user.roles.size());
    return UserDTO.from(user);
  }

  @Transactional
  public UserDTO updateRoles(Long id, List<String> rawRoles) {
    UserValidation.requirePositiveUserId(id);
    AppUser user = requireUser(id);
    long activeAdmins = AppUser.countActiveAdmins();
    Set<String> updated =
        resolveAndGuardUpdatedRoles(user.roles, user.active, rawRoles, activeAdmins);
    user.roles = new LinkedHashSet<>(updated);
    user.persist();
    activityService.record(
        ActivityCategory.USER.name(),
        "ROLES_UPDATED",
        null,
        user.id,
        "Rollen aktualisiert für " + user.displayName + " (" + String.join(", ", user.roles) + ")",
        ActivitySource.APP.name(),
        null);
    LOG.infof("user_roles_updated userId=%d roleCount=%d", user.id, user.roles.size());
    return UserDTO.from(user);
  }

  @Transactional
  public UserDTO updateUser(Long id, UpdateUserRequest request) {
    UserValidation.requirePositiveUserId(id);
    if (request == null) {
      throw AppException.badRequest("invalid_request", "Anfragedaten sind erforderlich");
    }
    AppUser user = requireUser(id);

    if (request.displayName() != null) {
      user.displayName = UserValidation.validateDisplayName(request.displayName());
    }
    if (request.email() != null) {
      user.email = request.email().isBlank() ? null : UserValidation.validateEmail(request.email());
    }
    if (request.avatarColor() != null) {
      user.avatarColor = UserValidation.validateAvatarColor(request.avatarColor());
    }
    if (request.active() != null) {
      guardAdminDeactivation(
          user.roles, user.active, request.active(), AppUser.countActiveAdmins());
      user.active = request.active();
    }

    user.persist();
    activityService.record(
        ActivityCategory.USER.name(),
        "UPDATED",
        null,
        user.id,
        "Benutzerprofil aktualisiert: " + user.displayName + (user.active ? "" : " (deaktiviert)"),
        ActivitySource.APP.name(),
        null);
    LOG.infof("user_updated userId=%d active=%s", user.id, user.active);
    return UserDTO.from(user);
  }

  @ActivateRequestContext
  @Transactional
  public AppUser findOrProvisionFromOidc(OidcClaims claims) {
    AppUser existing = AppUser.findByOidcSub(claims.sub());
    if (existing != null) {
      return existing;
    }

    Set<String> initialRoles =
        determineInitialRoles(claims, appConfig.auth().bootstrapAdminEmail());
    boolean isBootstrapAdmin = initialRoles.contains(Role.ADMIN.value());

    AppUser user = new AppUser();
    user.oidcSub = claims.sub();
    user.username = allocateUniqueUsername(claims);
    user.displayName = resolveDisplayName(claims, user.username);
    user.email = sanitizeOptionalEmail(claims.email());
    user.avatarColor = pickAvatarColor(claims.sub());
    user.active = true;
    user.roles = new LinkedHashSet<>(initialRoles);
    user.persist();

    LOG.infof(
        "user_provisioned userId=%d roleCount=%d bootstrapAdmin=%s",
        user.id, user.roles.size(), isBootstrapAdmin);
    return user;
  }

  public static Set<String> determineInitialRoles(
      OidcClaims claims, Optional<String> bootstrapAdminEmail) {
    boolean emailMatch =
        bootstrapAdminEmail != null
            && bootstrapAdminEmail.isPresent()
            && !bootstrapAdminEmail.get().isBlank()
            && claims.email() != null
            && claims.email().equalsIgnoreCase(bootstrapAdminEmail.get().trim());
    boolean projectAdmin =
        claims.zitadelRoles() != null && claims.zitadelRoles().contains(Role.ADMIN.value());
    if (emailMatch || projectAdmin) {
      return Role.BOOTSTRAP_ADMIN_ROLES;
    }
    return Set.of(Role.PENDING.value());
  }

  public static Set<String> computeApprovedRoles(List<String> extraRoles) {
    Set<String> roles = new LinkedHashSet<>();
    roles.add(Role.MEMBER.value());
    if (extraRoles != null && !extraRoles.isEmpty()) {
      roles.addAll(UserValidation.validateRoles(extraRoles));
    }
    roles.remove(Role.PENDING.value());
    return Collections.unmodifiableSet(roles);
  }

  public static Set<String> resolveAndGuardUpdatedRoles(
      Set<String> currentRoles, boolean active, List<String> rawNewRoles, long activeAdminCount) {
    Set<String> next = new LinkedHashSet<>(UserValidation.validateRoles(rawNewRoles));
    if (next.size() > 1) {
      next.remove(Role.PENDING.value());
    }
    boolean wasAdmin = currentRoles != null && currentRoles.contains(Role.ADMIN.value());
    boolean willBeAdmin = next.contains(Role.ADMIN.value());
    if (active && wasAdmin && !willBeAdmin && activeAdminCount <= 1) {
      throw AppException.conflict(
          "last_admin", "Dem letzten aktiven Admin kann die Admin-Rolle nicht entzogen werden");
    }
    return Collections.unmodifiableSet(next);
  }

  public static void guardAdminDeactivation(
      Set<String> currentRoles,
      boolean currentlyActive,
      boolean targetActive,
      long activeAdminCount) {
    boolean isAdmin = currentRoles != null && currentRoles.contains(Role.ADMIN.value());
    if (currentlyActive && !targetActive && isAdmin && activeAdminCount <= 1) {
      throw AppException.conflict(
          "last_admin", "Der letzte aktive Admin kann nicht deaktiviert werden");
    }
  }

  private AppUser requireUser(Long id) {
    AppUser user = AppUser.findById(id);
    if (user == null) {
      throw AppException.notFound("user_not_found", "Benutzer nicht gefunden");
    }
    return user;
  }

  private String allocateUniqueUsername(OidcClaims claims) {
    String candidate = deriveBaseUsername(claims);
    if (AppUser.findByUsername(candidate) == null) {
      return candidate;
    }
    for (int suffix = 2; suffix < 10_000; suffix++) {
      String suffixStr = "-" + suffix;
      int maxBaseLen = Math.max(1, 64 - suffixStr.length());
      String base =
          candidate.length() > maxBaseLen ? candidate.substring(0, maxBaseLen) : candidate;
      String attempt = base + suffixStr;
      if (AppUser.findByUsername(attempt) == null) {
        return attempt;
      }
    }
    return "user-" + shortHash(claims.sub(), 12);
  }

  private static String deriveBaseUsername(OidcClaims claims) {
    String source = claims.preferredUsername();
    if ((source == null || source.isBlank()) && claims.email() != null) {
      int at = claims.email().indexOf('@');
      source = at > 0 ? claims.email().substring(0, at) : claims.email();
    }
    if (source == null || source.isBlank()) {
      return "user-" + shortHash(claims.sub(), 8);
    }
    String sanitized =
        source.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9._-]", "-").replaceAll("-+", "-");
    sanitized = sanitized.replaceAll("^-+|-+$", "");
    if (sanitized.length() < 2) {
      return "user-" + shortHash(claims.sub(), 8);
    }
    return sanitized.length() > 64 ? sanitized.substring(0, 64) : sanitized;
  }

  private static String resolveDisplayName(OidcClaims claims, String fallbackUsername) {
    if (claims.name() != null && !claims.name().isBlank()) {
      String cleaned = claims.name().replaceAll("[\\p{Cntrl}]", "").trim();
      if (!cleaned.isEmpty()) {
        return cleaned.length() > 80 ? cleaned.substring(0, 80) : cleaned;
      }
    }
    return fallbackUsername;
  }

  private static String sanitizeOptionalEmail(String email) {
    if (email == null || email.isBlank()) {
      return null;
    }
    String cleaned = email.trim();
    if (cleaned.length() > 254 || cleaned.chars().anyMatch(c -> c < 0x20 || c == 0x7F)) {
      return null;
    }
    return cleaned;
  }

  private static String pickAvatarColor(String seed) {
    int idx = Math.floorMod(seed.hashCode(), AVATAR_PALETTE.size());
    return AVATAR_PALETTE.get(idx);
  }

  private static String shortHash(String input, int hexChars) {
    try {
      MessageDigest digest = MessageDigest.getInstance("SHA-256");
      byte[] hash = digest.digest((input == null ? "" : input).getBytes(StandardCharsets.UTF_8));
      return HexFormat.of().formatHex(hash).substring(0, Math.min(hexChars, 64));
    } catch (NoSuchAlgorithmException e) {
      throw AppException.internalError("hash_error", "Interner Fehler bei der Verarbeitung", e);
    }
  }
}
