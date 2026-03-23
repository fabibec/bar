package bar.app.config.boundary;

import org.eclipse.microprofile.config.inject.ConfigProperty;
import jakarta.ws.rs.GET;
import jakarta.ws.rs.Path;
import jakarta.ws.rs.Produces;
import jakarta.ws.rs.core.MediaType;
import java.util.Map;

@Path("/api/config")
public class ConfigResource {

    @ConfigProperty(name = "app.frontend.keycloak-url")
    String keycloakUrl;

    @ConfigProperty(name = "app.frontend.keycloak-realm")
    String keycloakRealm;

    @ConfigProperty(name = "app.frontend.keycloak-client-id")
    String keycloakClientId;

    @GET
    @Produces(MediaType.APPLICATION_JSON)
    public Map<String, String> getFrontendConfig() {
        // Return the config as a simple JSON object
        return Map.of(
            "url", keycloakUrl,
            "realm", keycloakRealm,
            "clientId", keycloakClientId
        );
    }
}
