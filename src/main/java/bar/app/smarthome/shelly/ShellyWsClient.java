package bar.app.smarthome.shelly;

import bar.app.common.AppConfig;
import bar.app.smarthome.shelly.ShellyRpcParser.ParseResult;
import bar.app.smarthome.shelly.ShellyRpcParser.ParseStatus;
import io.quarkus.runtime.ShutdownEvent;
import io.quarkus.runtime.StartupEvent;
import jakarta.annotation.PreDestroy;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.event.Observes;
import jakarta.inject.Inject;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.WebSocket;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.List;
import java.util.concurrent.CompletionStage;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Consumer;
import org.jboss.logging.Logger;

/** Direct WebSocket RPC client for Shelly 1 Gen4 with bounded frame reassembly and backoff. */
@ApplicationScoped
public class ShellyWsClient {

  private static final Logger LOG = Logger.getLogger(ShellyWsClient.class);
  private static final Duration CONNECT_TIMEOUT = Duration.ofSeconds(5);

  public record WsUpdate(
      boolean connected,
      boolean connectionChanged,
      String lastError,
      Boolean relayOn,
      Double temperatureC,
      Double humidityPct,
      Double batteryPct) {}

  private final AppConfig appConfig;
  private final List<Consumer<WsUpdate>> listeners = new CopyOnWriteArrayList<>();
  private final AtomicInteger nextReqId = new AtomicInteger(1);
  private final AtomicBoolean shuttingDown = new AtomicBoolean(false);
  private final AtomicBoolean connected = new AtomicBoolean(false);
  private final AtomicReference<String> lastError = new AtomicReference<>("");
  private final AtomicReference<BthomeSensorMap> sensorMap =
      new AtomicReference<>(BthomeSensorMap.empty());
  private final AtomicReference<WebSocket> socketRef = new AtomicReference<>();

  private final Object stateLock = new Object();
  private final Object rxLock = new Object();
  private final StringBuilder rxBuffer = new StringBuilder();
  private int rxBytes;
  private boolean rxOverflow;

  private int lastSetReqId = -1;
  private boolean lastSetTarget;
  private int reconnectAttempt;
  private ScheduledFuture<?> reconnectFuture;

  private volatile URI rpcUri;
  private volatile int reconnectMinSeconds = 2;
  private volatile int reconnectMaxSeconds = 30;
  private volatile HttpClient httpClient;
  private volatile ScheduledExecutorService scheduler;

  @Inject
  public ShellyWsClient(AppConfig appConfig) {
    this.appConfig = appConfig;
  }

  void onStart(@Observes StartupEvent event) {
    start();
  }

  void onStop(@Observes ShutdownEvent event) {
    stop();
  }

  @PreDestroy
  void preDestroy() {
    stop();
  }

  public void addListener(Consumer<WsUpdate> listener) {
    listeners.add(listener);
  }

  public boolean isConnected() {
    return connected.get();
  }

  public String lastError() {
    return lastError.get();
  }

  public synchronized void start() {
    AppConfig.Shelly cfg = appConfig.shelly();
    String rawIp = cfg.ip().orElse("").trim();
    if (!cfg.enabled() || rawIp.isEmpty()) {
      LOG.infov(
          "component=shelly_ws op=start status=idle enabled={0} ip_present={1}",
          cfg.enabled(), !rawIp.isEmpty());
      connected.set(false);
      lastError.set("");
      return;
    }

    if (!ShellyRpcParser.isValidIpv4(rawIp)) {
      LOG.errorv("component=shelly_ws op=start status=invalid_ip");
      throw new IllegalStateException("app.shelly.ip must be a valid IPv4 address when enabled");
    }

    this.rpcUri = URI.create(ShellyRpcParser.buildWsRpcUrl(rawIp));
    this.reconnectMinSeconds = Math.max(1, cfg.reconnectMinSeconds());
    this.reconnectMaxSeconds = Math.max(this.reconnectMinSeconds, cfg.reconnectMaxSeconds());
    this.shuttingDown.set(false);

    if (this.httpClient == null) {
      this.httpClient = HttpClient.newBuilder().connectTimeout(CONNECT_TIMEOUT).build();
    }
    if (this.scheduler == null || this.scheduler.isShutdown()) {
      this.scheduler =
          Executors.newSingleThreadScheduledExecutor(r -> {
            Thread t = new Thread(r, "shelly-ws-reconnect");
            t.setDaemon(true);
            return t;
          });
    }

    connectNow();
  }

  public synchronized void stop() {
    shuttingDown.set(true);
    synchronized (stateLock) {
      if (reconnectFuture != null) {
        reconnectFuture.cancel(false);
        reconnectFuture = null;
      }
    }
    WebSocket ws = socketRef.getAndSet(null);
    if (ws != null) {
      try {
        ws.sendClose(WebSocket.NORMAL_CLOSURE, "shutdown");
      } catch (RuntimeException e) {
        LOG.debugv("component=shelly_ws op=close err={0}", e.getClass().getSimpleName());
        ws.abort();
      }
    }
    if (scheduler != null) {
      scheduler.shutdownNow();
      scheduler = null;
    }
    if (connected.getAndSet(false)) {
      emit(new WsUpdate(false, true, "", null, null, null, null));
    }
  }

  public boolean toggleRelay() {
    WebSocket ws = socketRef.get();
    if (ws == null || !connected.get()) {
      return false;
    }
    int reqId = nextReqId.getAndIncrement();
    String body = ShellyRpcParser.buildSwitchToggle(reqId, 0);
    return sendText(ws, body, "toggle_relay");
  }

  public boolean setRelay(boolean on) {
    WebSocket ws = socketRef.get();
    if (ws == null || !connected.get()) {
      return false;
    }
    int reqId = nextReqId.getAndIncrement();
    String body = ShellyRpcParser.buildSwitchSet(reqId, 0, on);
    synchronized (stateLock) {
      lastSetReqId = reqId;
      lastSetTarget = on;
    }
    boolean ok = sendText(ws, body, "set_relay");
    if (!ok) {
      synchronized (stateLock) {
        if (lastSetReqId == reqId) {
          lastSetReqId = -1;
        }
      }
    }
    return ok;
  }

  private void connectNow() {
    if (shuttingDown.get() || rpcUri == null || httpClient == null) {
      return;
    }
    LOG.infov("component=shelly_ws op=connect uri={0}", rpcUri);
    httpClient
        .newWebSocketBuilder()
        .connectTimeout(CONNECT_TIMEOUT)
        .buildAsync(rpcUri, new RpcListener())
        .whenComplete((ws, err) -> {
          if (err != null) {
            LOG.warnv(
                "component=shelly_ws op=connect status=failed err={0}",
                err.getClass().getSimpleName());
            markDisconnected("ws_connect_err");
            scheduleReconnect();
          } else if (shuttingDown.get()) {
            ws.abort();
          } else {
            socketRef.set(ws);
          }
        });
  }

  private boolean sendText(WebSocket ws, String payload, String op) {
    try {
      ws.sendText(payload, true);
      return true;
    } catch (RuntimeException e) {
      LOG.warnv(
          "component=shelly_ws op={0} status=send_failed err={1}",
          op, e.getClass().getSimpleName());
      markDisconnected("ws_send_err");
      scheduleReconnect();
      return false;
    }
  }

  private void markDisconnected(String errCode) {
    socketRef.set(null);
    lastError.set(errCode != null ? errCode : "");
    boolean changed = connected.getAndSet(false);
    synchronized (rxLock) {
      rxBuffer.setLength(0);
      rxBytes = 0;
      rxOverflow = false;
    }
    emit(new WsUpdate(false, changed, lastError.get(), null, null, null, null));
  }

  private void scheduleReconnect() {
    if (shuttingDown.get() || scheduler == null || scheduler.isShutdown()) {
      return;
    }
    int delaySec;
    synchronized (stateLock) {
      if (reconnectFuture != null && !reconnectFuture.isDone()) {
        return;
      }
      long scaled = reconnectMinSeconds * (1L << Math.min(reconnectAttempt, 10));
      delaySec = (int) Math.min(scaled, reconnectMaxSeconds);
      reconnectAttempt = Math.min(reconnectAttempt + 1, 10);
      reconnectFuture = scheduler.schedule(this::connectNow, delaySec, TimeUnit.SECONDS);
    }
    LOG.infov("component=shelly_ws op=reconnect_scheduled delay_s={0}", delaySec);
  }

  private void handleFrame(String rawJson) {
    BthomeSensorMap currentMap = sensorMap.get();
    ParseResult parsed = ShellyRpcParser.parseMessage(rawJson, currentMap);
    if (parsed.sensorMap() != null) {
      sensorMap.set(parsed.sensorMap());
    }
    if (parsed.status() != ParseStatus.OK) {
      LOG.warnv(
          "component=shelly_ws op=parse status={0} bytes={1}",
          parsed.status(), rawJson.getBytes(StandardCharsets.UTF_8).length);
      return;
    }

    Boolean relayVal = parsed.relayOn();
    if (parsed.reqId() != null && parsed.wasOn() != null) {
      synchronized (stateLock) {
        if (lastSetReqId == parsed.reqId()) {
          relayVal = lastSetTarget;
          lastSetReqId = -1;
        }
      }
    }

    if (relayVal != null
        || parsed.temperatureC() != null
        || parsed.humidityPct() != null
        || parsed.batteryPct() != null) {
      LOG.debugv(
          "component=shelly_ws op=rx relay={0} temp_present={1} hum_present={2} bat_present={3}",
          relayVal,
          parsed.temperatureC() != null,
          parsed.humidityPct() != null,
          parsed.batteryPct() != null);
      emit(
          new WsUpdate(
              connected.get(),
              false,
              lastError.get(),
              relayVal,
              parsed.temperatureC(),
              parsed.humidityPct(),
              parsed.batteryPct()));
    }
  }

  private void emit(WsUpdate update) {
    for (Consumer<WsUpdate> listener : listeners) {
      try {
        listener.accept(update);
      } catch (RuntimeException e) {
        LOG.warnv(
            "component=shelly_ws op=listener status=failed err={0}", e.getClass().getSimpleName());
      }
    }
  }

  private final class RpcListener implements WebSocket.Listener {

    @Override
    public void onOpen(WebSocket webSocket) {
      socketRef.set(webSocket);
      synchronized (stateLock) {
        reconnectAttempt = 0;
        lastSetReqId = -1;
      }
      synchronized (rxLock) {
        rxBuffer.setLength(0);
        rxBytes = 0;
        rxOverflow = false;
      }
      lastError.set("");
      connected.set(true);
      LOG.infov("component=shelly_ws op=open status=connected uri={0}", rpcUri);
      emit(new WsUpdate(true, true, "", null, null, null, null));

      sendText(
          webSocket, ShellyRpcParser.buildGetStatus(nextReqId.getAndIncrement()), "get_status");
      sendText(
          webSocket,
          ShellyRpcParser.buildGetComponents(nextReqId.getAndIncrement()),
          "get_components");
      webSocket.request(1);
    }

    @Override
    public CompletionStage<?> onText(WebSocket webSocket, CharSequence data, boolean last) {
      String completedFrame = null;
      synchronized (rxLock) {
        String chunk = data.toString();
        int chunkBytes = chunk.getBytes(StandardCharsets.UTF_8).length;
        if (!rxOverflow) {
          if (rxBytes + chunkBytes > ShellyRpcParser.MAX_FRAME_BYTES) {
            rxOverflow = true;
            rxBuffer.setLength(0);
            rxBytes = 0;
            LOG.warnv(
                "component=shelly_ws op=rx status=frame_overflow limit={0}",
                ShellyRpcParser.MAX_FRAME_BYTES);
          } else {
            rxBuffer.append(chunk);
            rxBytes += chunkBytes;
          }
        }
        if (last) {
          if (!rxOverflow) {
            completedFrame = rxBuffer.toString();
          }
          rxBuffer.setLength(0);
          rxBytes = 0;
          rxOverflow = false;
        }
      }
      if (completedFrame != null) {
        handleFrame(completedFrame);
      }
      webSocket.request(1);
      return null;
    }

    @Override
    public CompletionStage<?> onClose(WebSocket webSocket, int statusCode, String reason) {
      LOG.warnv("component=shelly_ws op=close status_code={0}", statusCode);
      if (!shuttingDown.get()) {
        markDisconnected("ws_disconnected");
        scheduleReconnect();
      }
      return null;
    }

    @Override
    public void onError(WebSocket webSocket, Throwable error) {
      LOG.warnv(
          "component=shelly_ws op=error err={0}",
          error != null ? error.getClass().getSimpleName() : "unknown");
      if (!shuttingDown.get()) {
        markDisconnected("ws_error");
        scheduleReconnect();
      }
    }
  }
}
