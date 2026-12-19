package bar.app.common;

import io.smallrye.config.ConfigMapping;
import io.smallrye.config.WithDefault;
import jakarta.validation.constraints.Max;
import jakarta.validation.constraints.Min;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Pattern;
import java.util.Optional;

@ConfigMapping(prefix = "app")
public interface AppConfig {

  Auth auth();

  Shelly shelly();

  Mail mail();

  @WithDefault("Die Bar")
  @NotBlank
  String barName();

  interface Auth {
    @WithDefault("zitadel")
    @Pattern(regexp = "zitadel|dev")
    String mode();

    Optional<String> zitadelIssuer();

    Optional<String> zitadelClientId();

    @WithDefault("openid profile email urn:zitadel:iam:org:project:roles")
    @NotBlank
    String zitadelScope();

    Optional<String> bootstrapAdminEmail();

    Optional<String> zitadelServiceToken();

    Optional<String> zitadelOrgId();

    Optional<String> zitadelGoogleIdpId();

    Optional<String> zitadelAppleIdpId();

    Optional<String> publicUrl();

    @WithDefault("604800")
    @Min(300)
    @Max(2592000)
    int sessionLifetimeSeconds();
  }

  interface Shelly {
    @WithDefault("false")
    boolean enabled();

    Optional<String> ip();

    @WithDefault("bar")
    @NotBlank
    String location();

    @WithDefault("0.5")
    double defaultHysteresisC();

    @WithDefault("21.0")
    double defaultTargetC();

    @WithDefault("2")
    @Min(1)
    @Max(60)
    int reconnectMinSeconds();

    @WithDefault("30")
    @Min(2)
    @Max(300)
    int reconnectMaxSeconds();
  }

  interface Mail {
    @WithDefault("false")
    boolean smtpEnabled();

    @WithDefault("kasse@homebar.local")
    @NotBlank
    String fromAddress();

    @WithDefault("Die Bar Kasse")
    @NotBlank
    String fromName();
  }
}
