package bar.app.security;

import bar.app.user.entity.Role;
import jakarta.json.JsonObject;
import java.util.Collections;
import java.util.LinkedHashSet;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import org.eclipse.microprofile.jwt.JsonWebToken;
import org.jboss.logging.Logger;

public final class ZitadelClaimsExtractor {

  public static final String ZITADEL_PROJECT_ROLES_CLAIM = "urn:zitadel:iam:org:project:roles";

  private static final Logger LOG = Logger.getLogger(ZitadelClaimsExtractor.class);

  private ZitadelClaimsExtractor() {}

  public record OidcClaims(
      String sub, String preferredUsername, String email, String name, Set<String> zitadelRoles) {}

  public static OidcClaims fromJwt(JsonWebToken jwt) {
    String sub = stringClaim(jwt, "sub");
    if (sub == null || sub.isBlank()) {
      sub = jwt.getSubject();
    }
    String preferredUsername = stringClaim(jwt, "preferred_username");
    String email = stringClaim(jwt, "email");
    String name = stringClaim(jwt, "name");
    Set<String> roles = extractProjectRoleKeys(jwt.getClaim(ZITADEL_PROJECT_ROLES_CLAIM));
    return new OidcClaims(sub, preferredUsername, email, name, roles);
  }

  public static Set<String> extractProjectRoleKeys(Object rawClaim) {
    if (rawClaim == null) {
      return Set.of();
    }
    Set<String> result = new LinkedHashSet<>();
    if (rawClaim instanceof JsonObject jsonObject) {
      for (String key : jsonObject.keySet()) {
        addIfKnownRole(result, key);
      }
      return Collections.unmodifiableSet(result);
    }
    if (rawClaim instanceof Map<?, ?> map) {
      for (Object key : map.keySet()) {
        if (key instanceof String roleKey) {
          addIfKnownRole(result, roleKey);
        }
      }
      return Collections.unmodifiableSet(result);
    }
    LOG.debugf(
        "Ignoring unexpected Zitadel roles claim type=%s", rawClaim.getClass().getSimpleName());
    return Set.of();
  }

  private static void addIfKnownRole(Set<String> target, String key) {
    if (Role.isKnownRole(key)) {
      target.add(key.toLowerCase(Locale.ROOT));
    }
  }

  private static String stringClaim(JsonWebToken jwt, String name) {
    Object raw = jwt.getClaim(name);
    if (raw == null) {
      return null;
    }
    if (raw instanceof String s) {
      return s;
    }
    if (raw instanceof jakarta.json.JsonString js) {
      return js.getString();
    }
    return raw.toString();
  }
}
