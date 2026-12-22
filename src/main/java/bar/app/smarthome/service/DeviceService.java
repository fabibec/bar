package bar.app.smarthome.service;

import bar.app.activity.entity.ActivityCategory;
import bar.app.activity.entity.ActivitySource;
import bar.app.activity.service.ActivityService;
import bar.app.common.AppConfig;
import bar.app.common.AppException;
import bar.app.smarthome.dto.DeviceSnapshotDTO;
import bar.app.smarthome.dto.HeatingRequests;
import bar.app.smarthome.dto.HeatingRequests.UpdateConfigRequest;
import bar.app.smarthome.dto.WsCommand;
import bar.app.smarthome.entity.ClimateSensorState;
import bar.app.smarthome.entity.HeatingConfig;
import bar.app.smarthome.entity.SwitchState;
import bar.app.smarthome.heating.HeatingController;
import bar.app.smarthome.heating.HeatingController.ControlAction;
import bar.app.smarthome.shelly.ShellyWsClient;
import bar.app.smarthome.shelly.ShellyWsClient.WsUpdate;
import io.quarkus.narayana.jta.QuarkusTransaction;
import io.quarkus.runtime.StartupEvent;
import io.quarkus.scheduler.Scheduled;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.enterprise.event.Observes;
import jakarta.inject.Inject;
import jakarta.ws.rs.core.Response;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;
import org.jboss.logging.Logger;

/**
 * Orchestrates Shelly WebSocket telemetry, HeatingController state, DB persistence, and WS push.
 */
@ApplicationScoped
public class DeviceService {

  private static final Logger LOG = Logger.getLogger(DeviceService.class);
  private static final DateTimeFormatter HH_MM = DateTimeFormatter.ofPattern("HH:mm");

  private final AppConfig appConfig;
  private final ShellyWsClient shellyWsClient;
  private final ActivityService activityService;
  private final HeatingController controller = new HeatingController();
  private final List<Consumer<DeviceSnapshotDTO>> snapshotListeners = new CopyOnWriteArrayList<>();
  private final Object lock = new Object();

  private Double temperature;
  private Integer humidity;
  private Integer battery;
  private String trend = "stable";
  private Boolean lastPersistedRelayOn;
  private String shutdownTime = HeatingConfig.DEFAULT_SHUTDOWN_TIME;
  private LocalDate lastShutdownDate;
  private Instant updatedAt = Instant.now();

  @Inject
  public DeviceService(
      AppConfig appConfig, ShellyWsClient shellyWsClient, ActivityService activityService) {
    this.appConfig = appConfig;
    this.shellyWsClient = shellyWsClient;
    this.activityService = activityService;
  }

  void onStart(@Observes StartupEvent event) {
    loadInitialState();
    shellyWsClient.addListener(this::onWsUpdate);
  }

  public void addSnapshotListener(Consumer<DeviceSnapshotDTO> listener) {
    snapshotListeners.add(listener);
  }

  public void removeSnapshotListener(Consumer<DeviceSnapshotDTO> listener) {
    snapshotListeners.remove(listener);
  }

  public DeviceSnapshotDTO snapshot() {
    synchronized (lock) {
      return buildSnapshotLocked();
    }
  }

  public DeviceSnapshotDTO toggle() {
    if (!shellyWsClient.isConnected()) {
      throw new AppException(
          Response.Status.SERVICE_UNAVAILABLE,
          "shelly_offline",
          "Das Shelly-Relais ist derzeit nicht erreichbar");
    }
    long nowMs = monotonicMs();
    boolean sent = shellyWsClient.toggleRelay();
    if (!sent) {
      throw new AppException(
          Response.Status.SERVICE_UNAVAILABLE,
          "shelly_send_failed",
          "Schaltbefehl konnte nicht gesendet werden");
    }
    DeviceSnapshotDTO snap;
    boolean persistNeeded;
    synchronized (lock) {
      int prevTimer = controller.timerRemainingSeconds();
      controller.onManualToggle(nowMs);
      persistNeeded = prevTimer != controller.timerRemainingSeconds();
      updatedAt = Instant.now();
      snap = buildSnapshotLocked();
    }
    persistConfigSafe(snap, persistNeeded || !snap.autoEnabled());
    recordHeatingActivity("TOGGLE", "Heizung umgeschaltet", ActivitySource.APP);
    broadcast(snap);
    LOG.infov("component=device_service op=toggle relay_prev={0}", snap.relayOn());
    return snap;
  }

  public DeviceSnapshotDTO setRelay(boolean on) {
    if (!shellyWsClient.isConnected()) {
      throw new AppException(
          Response.Status.SERVICE_UNAVAILABLE,
          "shelly_offline",
          "Das Shelly-Relais ist derzeit nicht erreichbar");
    }
    long nowMs = monotonicMs();
    if (!shellyWsClient.setRelay(on)) {
      throw new AppException(
          Response.Status.SERVICE_UNAVAILABLE,
          "shelly_send_failed",
          "Relais-Zustand konnte nicht gesendet werden");
    }
    DeviceSnapshotDTO snap;
    synchronized (lock) {
      controller.onManualToggle(nowMs);
      updatedAt = Instant.now();
      snap = buildSnapshotLocked();
    }
    persistConfigSafe(snap, true);
    recordHeatingActivity(
        on ? "TURN_ON" : "TURN_OFF",
        on ? "Heizung eingeschaltet" : "Heizung ausgeschaltet",
        ActivitySource.APP);
    broadcast(snap);
    LOG.infov("component=device_service op=set_relay target_on={0}", on);
    return snap;
  }

  public DeviceSnapshotDTO setAuto(boolean enabled) {
    long nowMs = monotonicMs();
    ControlAction action;
    DeviceSnapshotDTO snap;
    synchronized (lock) {
      action = controller.setAutoEnabled(enabled, nowMs);
      updatedAt = Instant.now();
      snap = buildSnapshotLocked();
    }
    executeAction(action, "set_auto");
    persistConfigSafe(snap, true);
    recordHeatingActivity(
        "SET_AUTO",
        enabled ? "Heizungs-Automatik aktiviert" : "Heizungs-Automatik deaktiviert",
        ActivitySource.APP);
    broadcast(snap);
    LOG.infov("component=device_service op=set_auto enabled={0} action={1}", enabled, action);
    return snap;
  }

  public DeviceSnapshotDTO adjustTarget(Double delta, Double value) {
    if (delta == null && value == null) {
      throw AppException.badRequest("invalid_target", "Entweder delta oder value ist erforderlich");
    }
    if (delta != null) {
      HeatingRequests.validateDeltaTarget(delta);
    }
    if (value != null) {
      HeatingRequests.validateTarget(value);
    }
    long nowMs = monotonicMs();
    ControlAction action;
    DeviceSnapshotDTO snap;
    synchronized (lock) {
      if (value != null) {
        action = controller.setTarget(value, nowMs);
      } else {
        action = controller.adjustTarget(delta, nowMs);
      }
      updatedAt = Instant.now();
      snap = buildSnapshotLocked();
    }
    executeAction(action, "adjust_target");
    persistConfigSafe(snap, true);
    recordHeatingActivity(
        "SET_TARGET",
        "Zieltemperatur auf " + String.format("%.1f °C", snap.targetTemperature()) + " gesetzt",
        ActivitySource.APP);
    broadcast(snap);
    LOG.infov(
        "component=device_service op=adjust_target target_c={0} action={1}",
        snap.targetTemperature(), action);
    return snap;
  }

  public DeviceSnapshotDTO adjustTimer(int deltaHours) {
    HeatingRequests.validateTimerDelta(deltaHours);
    long nowMs = monotonicMs();
    ControlAction action;
    DeviceSnapshotDTO snap;
    synchronized (lock) {
      action = controller.adjustTimerHours(deltaHours, nowMs);
      updatedAt = Instant.now();
      snap = buildSnapshotLocked();
    }
    executeAction(action, "adjust_timer");
    persistConfigSafe(snap, true);
    recordHeatingActivity(
        "SET_TIMER",
        snap.timerRemainingSeconds() > 0
            ? "Heizungstimer geändert (" + Math.ceilDiv(snap.timerRemainingSeconds(), 60) + " min)"
            : "Heizungstimer deaktiviert",
        ActivitySource.APP);
    broadcast(snap);
    LOG.infov(
        "component=device_service op=adjust_timer delta_h={0} remaining_s={1} action={2}",
        deltaHours, snap.timerRemainingSeconds(), action);
    return snap;
  }

  public DeviceSnapshotDTO updateConfig(UpdateConfigRequest req) {
    HeatingRequests.validateConfigUpdate(req);
    long nowMs = monotonicMs();
    ControlAction action = ControlAction.NONE;
    DeviceSnapshotDTO snap;
    synchronized (lock) {
      if (req.hysteresisC() != null) {
        controller.setHysteresis(req.hysteresisC());
      }
      if (req.targetTemperature() != null) {
        action = controller.setTarget(req.targetTemperature(), nowMs);
      }
      if (req.shutdownTime() != null) {
        shutdownTime = req.shutdownTime();
      }
      updatedAt = Instant.now();
      snap = buildSnapshotLocked();
    }
    executeAction(action, "update_config");
    persistConfigSafe(snap, true);
    recordHeatingActivity(
        "UPDATE_CONFIG",
        "Heizungseinstellungen aktualisiert ("
            + String.format("%.1f °C", snap.targetTemperature())
            + ", Auto-Aus "
            + snap.shutdownTime()
            + ")",
        ActivitySource.APP);
    broadcast(snap);
    LOG.infov(
        "component=device_service op=update_config target_c={0} hyst_c={1} shutdown={2}",
        snap.targetTemperature(), snap.hysteresisC(), snap.shutdownTime());
    return snap;
  }

  public DeviceSnapshotDTO executeCommand(WsCommand cmd) {
    return switch (cmd.type()) {
      case TOGGLE -> toggle();
      case TURN_ON -> setRelay(true);
      case TURN_OFF -> setRelay(false);
      case SET_AUTO -> setAuto(Boolean.TRUE.equals(cmd.enabled()));
      case ADJUST_TARGET -> adjustTarget(cmd.delta(), cmd.targetTemperature());
      case ADJUST_TIMER -> adjustTimer(cmd.deltaHours());
      case SET_CONFIG ->
          updateConfig(
              new UpdateConfigRequest(
                  cmd.targetTemperature(), cmd.hysteresisC(), cmd.shutdownTime()));
    };
  }

  @Scheduled(every = "1s")
  void tick1s() {
    long nowMs = monotonicMs();
    ControlAction action;
    boolean shouldBroadcast;
    boolean shouldPersistConfig;
    DeviceSnapshotDTO snap = null;

    synchronized (lock) {
      boolean wasTimerActive = controller.isTimerActive();
      boolean wasAuto = controller.isAutoEnabled();
      int prevRemaining = controller.timerRemainingSeconds();

      action = controller.tick1s(nowMs);

      boolean nowTimerActive = controller.isTimerActive();
      boolean timerChanged =
          wasTimerActive != nowTimerActive || prevRemaining != controller.timerRemainingSeconds();
      boolean autoChanged = wasAuto != controller.isAutoEnabled();
      shouldPersistConfig = (wasTimerActive && !nowTimerActive) || autoChanged;
      shouldBroadcast =
          action != ControlAction.NONE
              || autoChanged
              || (timerChanged && (nowTimerActive || wasTimerActive));
      if (shouldBroadcast || shouldPersistConfig) {
        updatedAt = Instant.now();
        snap = buildSnapshotLocked();
      }
    }

    if (action != ControlAction.NONE) {
      executeAction(action, "tick_1s");
    }
    if (shouldPersistConfig && snap != null) {
      persistConfigSafe(snap, true);
    }
    if (shouldBroadcast && snap != null) {
      broadcast(snap);
    }
  }

  @Scheduled(cron = "0 * * * * ?")
  void checkDailyShutdown() {
    LocalDate today = LocalDate.now(ZoneId.systemDefault());
    String nowHhMm = LocalTime.now(ZoneId.systemDefault()).format(HH_MM);
    DeviceSnapshotDTO snap;
    boolean shouldTurnOff;

    synchronized (lock) {
      if (!nowHhMm.equals(shutdownTime) || today.equals(lastShutdownDate)) {
        return;
      }
      lastShutdownDate = today;
      controller.setAutoEnabled(false, monotonicMs());
      controller.syncTimerRemainingSeconds(0);
      shouldTurnOff = controller.isRelayOnline() && controller.isRelayOn();
      updatedAt = Instant.now();
      snap = buildSnapshotLocked();
    }

    LOG.infov(
        "component=device_service op=daily_shutdown time={0} turn_off={1}", nowHhMm, shouldTurnOff);
    if (shouldTurnOff) {
      shellyWsClient.setRelay(false);
    }
    persistConfigSafe(snap, true);
    recordHeatingActivity(
        "DAILY_SHUTDOWN",
        "Tägliche Auto-Abschaltung ausgeführt (" + nowHhMm + ")",
        ActivitySource.SYSTEM);
    broadcast(snap);
  }

  private void onWsUpdate(WsUpdate update) {
    long nowMs = monotonicMs();
    ControlAction action = ControlAction.NONE;
    boolean persistClimate = false;
    boolean persistSwitch = false;
    boolean switchValueToPersist = false;
    Double tempToPersist = null;
    Integer humToPersist = null;
    Integer batToPersist = null;
    DeviceSnapshotDTO snap;
    boolean changed = update.connectionChanged();

    synchronized (lock) {
      boolean relayStateSeen = update.connectionChanged() || update.relayOn() != null;
      if (relayStateSeen) {
        boolean relayOnVal = update.relayOn() != null ? update.relayOn() : controller.isRelayOn();
        ControlAction relayAction = controller.onRelayState(update.connected(), relayOnVal, nowMs);
        if (relayAction != ControlAction.NONE) {
          action = relayAction;
        }
      }

      if (update.relayOn() != null) {
        changed = true;
        if (lastPersistedRelayOn == null || lastPersistedRelayOn != update.relayOn()) {
          lastPersistedRelayOn = update.relayOn();
          persistSwitch = true;
          switchValueToPersist = update.relayOn();
        }
      }

      if (update.temperatureC() != null) {
        temperature = update.temperatureC();
        ControlAction tempAction = controller.onTemperature(temperature, nowMs);
        if (tempAction != ControlAction.NONE) {
          action = tempAction;
        }
        persistClimate = true;
        changed = true;
      }
      if (update.humidityPct() != null) {
        humidity = (int) Math.round(update.humidityPct());
        persistClimate = true;
        changed = true;
      }
      if (update.batteryPct() != null) {
        battery = (int) Math.round(update.batteryPct());
        persistClimate = true;
        changed = true;
      }

      if (persistClimate) {
        tempToPersist = temperature;
        humToPersist = humidity;
        batToPersist = battery;
      }

      if (!changed) {
        return;
      }
      updatedAt = Instant.now();
      snap = buildSnapshotLocked();
    }

    if (action != ControlAction.NONE) {
      executeAction(action, "ws_update");
    }
    if (persistSwitch) {
      persistSwitchSafe(switchValueToPersist);
    }
    if (persistClimate) {
      String computedTrend = persistClimateSafe(tempToPersist, humToPersist, batToPersist);
      if (computedTrend != null) {
        synchronized (lock) {
          trend = computedTrend;
          snap = buildSnapshotLocked();
        }
      }
    }
    broadcast(snap);
  }

  private void executeAction(ControlAction action, String source) {
    if (action == ControlAction.TURN_ON) {
      boolean ok = shellyWsClient.setRelay(true);
      LOG.infov(
          "component=device_service op=control source={0} action=TURN_ON sent={1}", source, ok);
    } else if (action == ControlAction.TURN_OFF) {
      boolean ok = shellyWsClient.setRelay(false);
      LOG.infov(
          "component=device_service op=control source={0} action=TURN_OFF sent={1}", source, ok);
    }
  }

  private void loadInitialState() {
    String location = appConfig.shelly().location();
    double defaultTarget = appConfig.shelly().defaultTargetC();
    double defaultHyst = appConfig.shelly().defaultHysteresisC();
    try {
      QuarkusTransaction.requiringNew()
          .run(() -> {
            HeatingConfig cfg = HeatingConfig.getSingleton();
            if (cfg == null) {
              cfg = new HeatingConfig();
              cfg.id = HeatingConfig.SINGLETON_ID;
              cfg.autoEnabled = false;
              cfg.targetTemperature = defaultTarget;
              cfg.hysteresisC = defaultHyst;
              cfg.shutdownTime = HeatingConfig.DEFAULT_SHUTDOWN_TIME;
              cfg.updatedAt = Instant.now();
              cfg.persist();
            }

            ClimateSensorState latestClimate = ClimateSensorState.getLatest(location);
            SwitchState latestSwitch = SwitchState.getLatest(location);

            synchronized (lock) {
              controller.configure(cfg.targetTemperature, cfg.hysteresisC);
              controller.setAutoEnabled(cfg.autoEnabled, monotonicMs());
              shutdownTime =
                  HeatingRequests.isValidShutdownTime(cfg.shutdownTime)
                      ? cfg.shutdownTime
                      : HeatingConfig.DEFAULT_SHUTDOWN_TIME;

              if (cfg.timerEndsAt != null) {
                long remaining = Duration.between(Instant.now(), cfg.timerEndsAt).getSeconds();
                if (remaining > 0) {
                  controller.syncTimerRemainingSeconds((int) remaining);
                }
              }
              if (latestClimate != null) {
                temperature = latestClimate.temperature;
                humidity = latestClimate.humidity;
                battery = latestClimate.battery;
                trend = latestClimate.trend != null ? latestClimate.trend : "stable";
                if (temperature != null) {
                  controller.onTemperature(temperature, monotonicMs());
                }
              }
              if (latestSwitch != null) {
                lastPersistedRelayOn = latestSwitch.isOn;
                controller.onRelayState(false, latestSwitch.isOn, monotonicMs());
              }
              updatedAt = Instant.now();
            }
          });
      LOG.infov("component=device_service op=startup status=loaded location={0}", location);
    } catch (RuntimeException e) {
      LOG.warnv(
          "component=device_service op=startup status=db_load_failed err={0}",
          e.getClass().getSimpleName());
      synchronized (lock) {
        controller.configure(defaultTarget, defaultHyst);
      }
    }
  }

  private void persistConfigSafe(DeviceSnapshotDTO snap, boolean doPersist) {
    if (!doPersist) {
      return;
    }
    try {
      QuarkusTransaction.requiringNew()
          .run(() -> {
            HeatingConfig cfg = HeatingConfig.getSingleton();
            if (cfg == null) {
              cfg = new HeatingConfig();
              cfg.id = HeatingConfig.SINGLETON_ID;
              cfg.persist();
            }
            cfg.autoEnabled = snap.autoEnabled();
            cfg.targetTemperature = snap.targetTemperature();
            cfg.hysteresisC = snap.hysteresisC();
            cfg.shutdownTime = snap.shutdownTime();
            cfg.timerEndsAt =
                snap.timerRemainingSeconds() > 0
                    ? Instant.now().plusSeconds(snap.timerRemainingSeconds())
                    : null;
            cfg.updatedAt = Instant.now();
          });
    } catch (RuntimeException e) {
      LOG.warnv(
          "component=device_service op=persist_config status=failed err={0}",
          e.getClass().getSimpleName());
    }
  }

  private void persistSwitchSafe(boolean isOn) {
    String location = appConfig.shelly().location();
    try {
      QuarkusTransaction.requiringNew()
          .run(() -> {
            SwitchState state = new SwitchState();
            state.recordedAt = Instant.now();
            state.location = location;
            state.isOn = isOn;
            state.persist();
          });
    } catch (RuntimeException e) {
      LOG.warnv(
          "component=device_service op=persist_switch status=failed err={0}",
          e.getClass().getSimpleName());
    }
  }

  private String persistClimateSafe(Double temp, Integer hum, Integer bat) {
    String location = appConfig.shelly().location();
    try {
      return QuarkusTransaction.requiringNew()
          .call(() -> {
            ClimateSensorState state = new ClimateSensorState();
            state.recordedAt = Instant.now();
            state.location = location;
            state.temperature = temp;
            state.humidity = hum;
            state.battery = bat;
            state.persist();
            List<ClimateSensorState> recent =
                ClimateSensorState.find("location = ?1 ORDER BY recordedAt DESC", location)
                    .page(0, 10)
                    .list();
            return ClimateSensorState.computeTrend(recent);
          });
    } catch (RuntimeException e) {
      LOG.warnv(
          "component=device_service op=persist_climate status=failed err={0}",
          e.getClass().getSimpleName());
      return null;
    }
  }

  private DeviceSnapshotDTO buildSnapshotLocked() {
    return new DeviceSnapshotDTO(
        "snapshot",
        shellyWsClient.isConnected(),
        controller.isRelayOn(),
        shellyWsClient.lastError(),
        temperature,
        humidity,
        battery,
        trend,
        controller.isAutoEnabled(),
        controller.targetC(),
        controller.hysteresisC(),
        controller.timerRemainingSeconds(),
        controller.isTimerActive(),
        shutdownTime,
        updatedAt);
  }

  private void recordHeatingActivity(String action, String summary, ActivitySource source) {
    try {
      QuarkusTransaction.requiringNew()
          .run(() ->
              activityService.record(
                  ActivityCategory.HEATING.name(),
                  action,
                  null,
                  null,
                  summary,
                  source.name(),
                  null));
    } catch (RuntimeException e) {
      LOG.warnv(
          "component=device_service op=activity_log status=failed err={0}",
          e.getClass().getSimpleName());
    }
  }

  private void broadcast(DeviceSnapshotDTO snap) {
    for (Consumer<DeviceSnapshotDTO> listener : snapshotListeners) {
      try {
        listener.accept(snap);
      } catch (RuntimeException e) {
        LOG.warnv(
            "component=device_service op=broadcast status=failed err={0}",
            e.getClass().getSimpleName());
      }
    }
  }

  private static long monotonicMs() {
    return TimeUnit.NANOSECONDS.toMillis(System.nanoTime());
  }
}
