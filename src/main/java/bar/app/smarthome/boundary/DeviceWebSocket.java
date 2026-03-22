package bar.app.smarthome.boundary;

import bar.app.smarthome.service.DeviceService;
import io.quarkus.websockets.next.OnOpen;
import io.quarkus.websockets.next.OnTextMessage;
import io.quarkus.websockets.next.OpenConnections;
import io.quarkus.websockets.next.WebSocket;
import io.quarkus.websockets.next.WebSocketConnection;
import jakarta.inject.Inject;
import com.fasterxml.jackson.databind.ObjectMapper;

@WebSocket(path = "/ws/devices")
public class DeviceWebSocket {

    @Inject DeviceService deviceService;
    @Inject WebSocketConnection connection;
    @Inject OpenConnections openConnections;
    @Inject ObjectMapper mapper;

    // 1. User opens the dashboard
    @OnOpen
    public void onOpen() {
        // We pass the specific connection so the service only updates THIS new user,
        // rather than broadcasting the initial sync to everyone currently online.
        deviceService.syncUiOnConnect(connection);
    }

    // 2. User clicks a button on the dashboard
    @OnTextMessage
    public void onMessage(String command) {
        // The WebSocket is dumb. It just routes the string to the brain.
        if ("TURN_ON".equals(command)) {
            deviceService.turnOnHeater("bar");
        } else if ("TURN_OFF".equals(command)) {
            deviceService.turnOffHeater("bar");
        }
    }

    // 3. A helper for the Service to shout data to all connected browsers
    public void broadcast(Object data) {
        try {
            String json = mapper.writeValueAsString(data);
            openConnections.forEach(c -> c.sendTextAndAwait(json));
        } catch (Exception e) {
            e.printStackTrace();
        }
    }
}
