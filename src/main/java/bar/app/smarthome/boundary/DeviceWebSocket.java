package bar.app.smarthome.boundary;

import bar.app.smarthome.service.DeviceService;
import io.quarkus.oidc.BearerTokenAuthentication;
import io.quarkus.security.identity.SecurityIdentity;
import io.quarkus.websockets.next.OnOpen;
import io.quarkus.websockets.next.OnTextMessage;
import io.quarkus.websockets.next.OpenConnections;
import io.quarkus.websockets.next.WebSocket;
import io.quarkus.websockets.next.WebSocketConnection;
import jakarta.annotation.security.RolesAllowed;
import jakarta.inject.Inject;
import com.fasterxml.jackson.databind.ObjectMapper;

@BearerTokenAuthentication
@WebSocket(path = "/ws/devices")
public class DeviceWebSocket {

    @Inject
    DeviceService deviceService;

    @Inject
    WebSocketConnection connection;

    @Inject
    OpenConnections openConnections;

    @Inject
    ObjectMapper mapper;

    @Inject
    SecurityIdentity identity;

    @OnOpen
    @RolesAllowed("base")
    public void onOpen() {
        if (identity.isAnonymous()) {
            // This is what triggers the 1008 if the token isn't verified
            throw new RuntimeException("Unauthorized");
        }
        System.out.println("User roles: " + identity.getRoles());
        // We pass the specific connection so the service only updates THIS new user,
        // rather than broadcasting the initial sync to everyone currently online.
        deviceService.syncUiOnConnect(connection);
    }

    @OnTextMessage
    @RolesAllowed("smarthome_control")
    public void onMessage(String command) {
        // The WebSocket is dumb. It just routes the string to the brain.
        if ("TURN_ON".equals(command)) {
            deviceService.turnOnHeater("bar");
        } else if ("TURN_OFF".equals(command)) {
            deviceService.turnOffHeater("bar");
        }
    }

    public void broadcast(Object data) {
        try {
            String json = mapper.writeValueAsString(data);
            openConnections.forEach(c -> c.sendTextAndAwait(json));
        } catch (Exception e) {
            e.printStackTrace();
        }
    }
}
