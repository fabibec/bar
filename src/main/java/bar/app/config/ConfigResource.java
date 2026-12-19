package bar.app.config;

import bar.app.common.AppConfig;
import jakarta.annotation.security.PermitAll;
import jakarta.inject.Inject;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;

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
    return new ConfigDTO(
        auth.mode(),
        auth.zitadelIssuer().orElse(""),
        auth.zitadelClientId().orElse(""),
        auth.zitadelScope(),
        appConfig.barName());
  }
}
