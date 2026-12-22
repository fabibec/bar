package bar.app.security;

import bar.app.common.AppException;
import bar.app.security.ZitadelSessionClient.PasskeyInfo;
import bar.app.security.ZitadelSessionClient.PasskeyRegistrationStart;
import bar.app.user.entity.AppUser;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import java.util.List;
import java.util.regex.Pattern;
import org.jboss.logging.Logger;
import tools.jackson.databind.JsonNode;

/** Passkey management for the signed-in user; Zitadel stores the credentials. */
@ApplicationScoped
public class PasskeyService {

  private static final Logger LOG = Logger.getLogger(PasskeyService.class);
  private static final Pattern SAFE_ID = Pattern.compile("^[a-zA-Z0-9_-]{1,128}$");

  private final ZitadelSessionService sessionService;
  private final ZitadelSessionClient client;

  @Inject
  public PasskeyService(ZitadelSessionService sessionService, ZitadelSessionClient client) {
    this.sessionService = sessionService;
    this.client = client;
  }

  public PasskeyRegistrationStart startRegistration(AppUser user) {
    String domain = sessionService.requirePasskeyDomain();
    PasskeyRegistrationStart started = client.startPasskeyRegistration(zitadelUserId(user), domain);
    LOG.infof("component=passkey op=register_start status=success userId=%d", user.id);
    return started;
  }

  public void finishRegistration(
      AppUser user, String rawPasskeyId, String rawName, JsonNode rawCredential) {
    sessionService.requirePasskeyDomain();
    String passkeyId = requireSafeId(rawPasskeyId);
    String name = Passkeys.sanitizeName(rawName);
    var credential = Passkeys.parseRegistrationCredential(rawCredential);
    client.verifyPasskeyRegistration(zitadelUserId(user), passkeyId, credential, name);
    LOG.infof("component=passkey op=register_finish status=success userId=%d", user.id);
  }

  /** Only completed registrations; abandoned ones stay pending in Zitadel and are hidden. */
  public List<PasskeyInfo> list(AppUser user) {
    sessionService.requirePasskeyDomain();
    return client.listPasskeys(zitadelUserId(user)).stream().filter(PasskeyInfo::ready).toList();
  }

  public void remove(AppUser user, String rawPasskeyId) {
    sessionService.requirePasskeyDomain();
    client.removePasskey(zitadelUserId(user), requireSafeId(rawPasskeyId));
    LOG.infof("component=passkey op=remove status=success userId=%d", user.id);
  }

  private static String zitadelUserId(AppUser user) {
    if (user.oidcSub == null || !SAFE_ID.matcher(user.oidcSub).matches()) {
      throw AppException.badRequest(
          "passkey_unsupported_account", "Für dieses Konto sind keine Passkeys möglich");
    }
    return user.oidcSub;
  }

  private static String requireSafeId(String raw) {
    if (raw == null || !SAFE_ID.matcher(raw).matches()) {
      throw AppException.badRequest("invalid_passkey_id", "Ungültige Passkey-Kennung");
    }
    return raw;
  }
}
