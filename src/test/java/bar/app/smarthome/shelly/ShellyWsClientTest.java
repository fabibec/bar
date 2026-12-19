package bar.app.smarthome.shelly;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;

import bar.app.common.AppConfig;
import java.lang.reflect.Proxy;
import java.util.Optional;
import org.junit.jupiter.api.Test;

class ShellyWsClientTest {

  private static AppConfig configWith(boolean enabled, String ip) {
    AppConfig.Shelly shelly =
        (AppConfig.Shelly)
            Proxy.newProxyInstance(
                AppConfig.Shelly.class.getClassLoader(),
                new Class<?>[] {AppConfig.Shelly.class},
                (proxy, method, args) ->
                    switch (method.getName()) {
                      case "enabled" -> enabled;
                      case "ip" -> Optional.ofNullable(ip);
                      case "location" -> "bar";
                      case "defaultHysteresisC" -> 0.5;
                      case "defaultTargetC" -> 21.0;
                      case "reconnectMinSeconds" -> 2;
                      case "reconnectMaxSeconds" -> 30;
                      default -> throw new UnsupportedOperationException(method.getName());
                    });
    return (AppConfig)
        Proxy.newProxyInstance(
            AppConfig.class.getClassLoader(),
            new Class<?>[] {AppConfig.class},
            (proxy, method, args) ->
                switch (method.getName()) {
                  case "auth" -> null;
                  case "shelly" -> shelly;
                  case "mail" -> null;
                  case "barName" -> "Die Bar";
                  default -> throw new UnsupportedOperationException(method.getName());
                });
  }

  @Test
  void staysIdleWhenDisabledOrIpEmpty() {
    ShellyWsClient disabled = new ShellyWsClient(configWith(false, "not-an-ip"));
    disabled.start();
    assertFalse(disabled.isConnected());
    assertEquals("", disabled.lastError());
    assertFalse(disabled.toggleRelay());
    assertFalse(disabled.setRelay(true));
    disabled.stop();

    ShellyWsClient emptyIp = new ShellyWsClient(configWith(true, "   "));
    emptyIp.start();
    assertFalse(emptyIp.isConnected());
    emptyIp.stop();
  }

  @Test
  void failsFastOnInvalidIpv4WhenEnabled() {
    ShellyWsClient client = new ShellyWsClient(configWith(true, "10.0.0.01"));
    assertThrows(IllegalStateException.class, client::start);
  }
}
