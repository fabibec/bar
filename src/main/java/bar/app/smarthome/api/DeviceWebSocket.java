package bar.app.smarthome.api;

import bar.app.common.AppException;
import bar.app.common.ErrorResponse;
import bar.app.smarthome.dto.DeviceSnapshotDTO;
import bar.app.smarthome.dto.WsCommand;
import bar.app.smarthome.service.DeviceService;
import io.quarkus.runtime.StartupEvent;
import io.quarkus.websockets.next.OnClose;
import io.quarkus.websockets.next.OnError;
import io.quarkus.websockets.next.OnOpen;
import io.quarkus.websockets.next.OnTextMessage;
import io.quarkus.websockets.next.WebSocket;
import io.quarkus.websockets.next.WebSocketConnection;
import jakarta.annotation.security.RolesAllowed;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.event.Observes;
import jakarta.inject.Inject;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import org.jboss.logging.Logger;
import tools.jackson.databind.ObjectMapper;

@WebSocket(path = "/ws/devices")
@ApplicationScoped
public class DeviceWebSocket {

  private static final Logger LOG = Logger.getLogger(DeviceWebSocket.class);

  private final DeviceService deviceService;
  private final ObjectMapper objectMapper;
  private final Set<WebSocketConnection> connections = ConcurrentHashMap.newKeySet();

  @Inject
  public DeviceWebSocket(DeviceService deviceService, ObjectMapper objectMapper) {
    this.deviceService = deviceService;
    this.objectMapper = objectMapper;
  }

  void onStart(@Observes StartupEvent event) {
    deviceService.addSnapshotListener(this::broadcast);
  }

  @OnOpen
  @RolesAllowed({"member", "smarthome", "admin"})
  public void onOpen(WebSocketConnection connection) {
    connections.add(connection);
    LOG.debugv("component=device_ws op=open conn_id={0}", connection.id());
    sendJson(connection, deviceService.snapshot());
  }

  @OnClose
  public void onClose(WebSocketConnection connection) {
    connections.remove(connection);
    LOG.debugv("component=device_ws op=close conn_id={0}", connection.id());
  }

  @OnError
  public void onError(WebSocketConnection connection, Throwable error) {
    connections.remove(connection);
    LOG.warnv(
        "component=device_ws op=error conn_id={0} err={1}",
        connection.id(), error != null ? error.getClass().getSimpleName() : "unknown");
  }

  @OnTextMessage
  @RolesAllowed({"smarthome", "admin"})
  public void onMessage(WebSocketConnection connection, String payload) {
    try {
      WsCommand command = WsCommand.parse(payload);
      deviceService.executeCommand(command);
    } catch (AppException e) {
      LOG.warnv(
          "component=device_ws op=command status=rejected conn_id={0} code={1}",
          connection.id(), e.code());
      sendJson(connection, ErrorResponse.of(e.code(), e.getMessage()));
    } catch (RuntimeException e) {
      LOG.warnv(
          "component=device_ws op=command status=error conn_id={0} err={1}",
          connection.id(), e.getClass().getSimpleName());
      sendJson(
          connection, ErrorResponse.of("internal_error", "Befehl konnte nicht verarbeitet werden"));
    }
  }

  private void broadcast(DeviceSnapshotDTO snapshot) {
    if (connections.isEmpty()) {
      return;
    }
    String json;
    try {
      json = objectMapper.writeValueAsString(snapshot);
    } catch (RuntimeException e) {
      LOG.warnv(
          "component=device_ws op=serialize status=failed err={0}", e.getClass().getSimpleName());
      return;
    }
    for (WebSocketConnection conn : connections) {
      if (conn.isOpen()) {
        conn.sendText(json)
            .subscribe()
            .with(
                ignored -> {},
                err ->
                    LOG.debugv(
                        "component=device_ws op=send status=failed conn_id={0} err={1}",
                        conn.id(), err.getClass().getSimpleName()));
      } else {
        connections.remove(conn);
      }
    }
  }

  private void sendJson(WebSocketConnection connection, Object payload) {
    if (!connection.isOpen()) {
      return;
    }
    try {
      String json = objectMapper.writeValueAsString(payload);
      connection
          .sendText(json)
          .subscribe()
          .with(
              ignored -> {},
              err ->
                  LOG.debugv(
                      "component=device_ws op=send status=failed conn_id={0} err={1}",
                      connection.id(), err.getClass().getSimpleName()));
    } catch (RuntimeException e) {
      LOG.warnv(
          "component=device_ws op=serialize status=failed conn_id={0} err={1}",
          connection.id(), e.getClass().getSimpleName());
    }
  }
}
