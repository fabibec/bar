package bar.app.security;

import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import tools.jackson.databind.JsonNode;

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

  /** Session with only a user check plus the WebAuthn request options for the browser. */
  record WebAuthnChallenge(SessionCredentials credentials, JsonNode publicKey) {
    @Override
    public String toString() {
      return "WebAuthnChallenge[credentials=" + credentials + "]";
    }
  }

  record PasskeyRegistrationStart(String passkeyId, JsonNode publicKey) {}

  record PasskeyInfo(String id, String name, boolean ready) {}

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

  WebAuthnChallenge createWebAuthnSession(String loginName, String domain, int lifetimeSeconds);

  /**
   * Adds the WebAuthn assertion to a pending session and extends its lifetime. Returns the new
   * session token; the previous one is invalidated by Zitadel.
   */
  String checkWebAuthnSession(String sessionId, Map<String, Object> assertion, int lifetimeSeconds);

  PasskeyRegistrationStart startPasskeyRegistration(String userId, String domain);

  void verifyPasskeyRegistration(
      String userId, String passkeyId, Map<String, Object> credential, String name);

  List<PasskeyInfo> listPasskeys(String userId);

  void removePasskey(String userId, String passkeyId);
}
