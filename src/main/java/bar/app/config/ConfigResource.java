package bar.app.config;

import bar.app.common.AppConfig;
import jakarta.annotation.security.PermitAll;
import jakarta.inject.Inject;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import java.util.Optional;

@Path("/api/config")
@Produces(MediaType.APPLICATION_JSON)
public class ConfigResource {

  private final AppConfig appConfig;

  @Inject
  public ConfigResource(AppConfig appConfig) {
    this.appConfig = appConfig;
  }

  @GET
  @PermitAll
  public ConfigDTO getConfig() {
    AppConfig.Auth auth = appConfig.auth();
    boolean issuerPresent = isPresent(auth.zitadelIssuer());
    boolean serviceTokenPresent = isPresent(auth.zitadelServiceToken());
    boolean googleIdpIdPresent = isPresent(auth.zitadelGoogleIdpId());
    boolean appleIdpIdPresent = isPresent(auth.zitadelAppleIdpId());
    boolean sessionApiReady = "zitadel".equals(auth.mode()) && issuerPresent && serviceTokenPresent;

    return new ConfigDTO(
        auth.mode(),
        auth.zitadelIssuer().orElse(""),
        auth.zitadelClientId().orElse(""),
        auth.zitadelScope(),
        appConfig.barName(),
        sessionApiReady,
        sessionApiReady,
        sessionApiReady && googleIdpIdPresent,
        sessionApiReady && appleIdpIdPresent);
  }

  private static boolean isPresent(Optional<String> value) {
    return value != null && value.map(s -> !s.isBlank()).orElse(false);
  }
}
