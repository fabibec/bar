package bar.app.security;

import java.time.Instant;
import java.util.Optional;

public interface ZitadelSessionClient {

  record SessionCredentials(String sessionId, String sessionToken) {
    @Override
    public String toString() {
      return "SessionCredentials[sessionId=" + sessionId + ", sessionToken=<redacted>]";
    }
  }

  record ValidatedSession(
      String sessionId, String userId, String loginName, String displayName, Instant expiresAt) {}

  record ZitadelUserProfile(
      String userId,
      String username,
      String givenName,
      String familyName,
      String displayName,
      String email) {}

  record IdpLink(String idpId, String userId, String userName) {}

  record CreateHumanUserCommand(
      String email,
      String givenName,
      String familyName,
      String displayName,
      Optional<String> password,
      Optional<IdpLink> idpLink) {
    @Override
    public String toString() {
      return "CreateHumanUserCommand[email=<redacted>, hasPassword="
          + (password != null && password.isPresent())
          + ", hasIdpLink="
          + (idpLink != null && idpLink.isPresent())
          + "]";
    }
  }

  record IdpIntentStartResult(String authUrl) {}

  record IdpIntentDetails(
      String userId,
      IdpLink idpLink,
      String email,
      String givenName,
      String familyName,
      String displayName) {}

  SessionCredentials createPasswordSession(String loginName, String password, int lifetimeSeconds);

  SessionCredentials createIdpSession(
      String userId, String idpIntentId, String idpIntentToken, int lifetimeSeconds);

  Optional<ValidatedSession> validateSession(String sessionId, String sessionToken);

  void terminateSession(String sessionId, String sessionToken);

  ZitadelUserProfile getUser(String userId);

  /**
   * Resolves the login name of the single user owning {@code email}. Empty when no user or more
   * than one user matches, so ambiguous addresses never pick an account.
   */
  Optional<String> findLoginNameByEmail(String email);

  String createHumanUser(CreateHumanUserCommand command);

  IdpIntentStartResult startIdpIntent(String idpId, String successUrl, String failureUrl);

  IdpIntentDetails retrieveIdpIntent(String idpIntentId, String idpIntentToken);
}
