package bar.app.smarthome.heating;

/** Deterministic heating hysteresis, cooldown, and timer state machine. */
public final class HeatingController {

  public static final double MIN_TARGET_C = 10.0;
  public static final double MAX_TARGET_C = 30.0;
  public static final double DEFAULT_TARGET_C = 21.0;
  public static final double MIN_HYSTERESIS_C = 0.1;
  public static final double MAX_HYSTERESIS_C = 3.0;
  public static final double DEFAULT_HYSTERESIS_C = 0.5;
  public static final double MIN_VALID_TEMP_C = -40.0;
  public static final double MAX_VALID_TEMP_C = 80.0;
  public static final int MAX_TIMER_SECONDS = 12 * 3600;
  public static final long COOLDOWN_MS = 60_000L;

  private static final double HYSTERESIS_EPS = 0.001;

  public enum ControlAction {
    NONE,
    TURN_ON,
    TURN_OFF
  }

  private double targetC = DEFAULT_TARGET_C;
  private double hysteresisC = DEFAULT_HYSTERESIS_C;
  private boolean autoEnabled;
  private boolean relayOnline;
  private boolean relayIsOn;
  private boolean hasTemp;
  private double currentTempC;
  private int timerRemainingSeconds;
  private boolean pendingTimerOff;
  private boolean hasSwitched;
  private long lastSwitchMs;

  public void configure(double targetC, double hysteresisC) {
    this.targetC = clampTarget(targetC);
    this.hysteresisC = clampHysteresis(hysteresisC);
  }

  public double targetC() {
    return targetC;
  }

  public double hysteresisC() {
    return hysteresisC;
  }

  public boolean isAutoEnabled() {
    return autoEnabled;
  }

  public boolean isTimerActive() {
    return timerRemainingSeconds > 0;
  }

  public int timerRemainingSeconds() {
    return timerRemainingSeconds;
  }

  public boolean isRelayOnline() {
    return relayOnline;
  }

  public boolean isRelayOn() {
    return relayIsOn;
  }

  public boolean hasPendingTimerOff() {
    return pendingTimerOff;
  }

  public boolean hasTemp() {
    return hasTemp;
  }

  public double currentTempC() {
    return currentTempC;
  }

  public ControlAction setAutoEnabled(boolean enabled, long nowMs) {
    this.autoEnabled = enabled;
    if (!this.autoEnabled) {
      return ControlAction.NONE;
    }
    this.pendingTimerOff = false;
    return evaluateHysteresis(nowMs);
  }

  public ControlAction setTarget(double targetC, long nowMs) {
    this.targetC = clampTarget(targetC);
    return autoEnabled ? evaluateHysteresis(nowMs) : ControlAction.NONE;
  }

  public ControlAction adjustTarget(double deltaC, long nowMs) {
    if (Double.isFinite(deltaC)) {
      this.targetC = clampTarget(this.targetC + deltaC);
    }
    return autoEnabled ? evaluateHysteresis(nowMs) : ControlAction.NONE;
  }

  public void setHysteresis(double hysteresisC) {
    this.hysteresisC = clampHysteresis(hysteresisC);
  }

  public ControlAction adjustTimerHours(int deltaHours, long nowMs) {
    if (deltaHours > 0) {
      int addS = deltaHours <= 12 ? deltaHours * 3600 : MAX_TIMER_SECONDS;
      timerRemainingSeconds = Math.min(MAX_TIMER_SECONDS, timerRemainingSeconds + addS);
      pendingTimerOff = false;
      if (!autoEnabled && relayOnline && !relayIsOn) {
        hasSwitched = true;
        lastSwitchMs = nowMs;
        return ControlAction.TURN_ON;
      }
      return autoEnabled ? evaluateHysteresis(nowMs) : ControlAction.NONE;
    }

    if (deltaHours < 0 && timerRemainingSeconds > 0) {
      int subS = deltaHours >= -12 ? (-deltaHours) * 3600 : MAX_TIMER_SECONDS;
      if (timerRemainingSeconds <= subS) {
        timerRemainingSeconds = 0;
        autoEnabled = false;
        return requestTimerOff(nowMs);
      }
      timerRemainingSeconds -= subS;
    }
    return ControlAction.NONE;
  }

  public ControlAction onTemperature(double tempC, long nowMs) {
    if (!Double.isFinite(tempC) || tempC < MIN_VALID_TEMP_C || tempC > MAX_VALID_TEMP_C) {
      return ControlAction.NONE;
    }
    hasTemp = true;
    currentTempC = tempC;
    return autoEnabled ? evaluateHysteresis(nowMs) : ControlAction.NONE;
  }

  public ControlAction onRelayState(boolean online, boolean isOn, long nowMs) {
    boolean wasOn = this.relayIsOn;
    this.relayOnline = online;
    this.relayIsOn = isOn;
    if (online && !isOn) {
      pendingTimerOff = false;
    }
    if (!autoEnabled && timerRemainingSeconds > 0 && wasOn && online && !isOn) {
      timerRemainingSeconds = 0;
      pendingTimerOff = false;
    }
    return autoEnabled ? evaluateHysteresis(nowMs) : ControlAction.NONE;
  }

  public void onManualToggle(long nowMs) {
    autoEnabled = false;
    if (relayIsOn) {
      timerRemainingSeconds = 0;
      pendingTimerOff = false;
    }
    hasSwitched = true;
    lastSwitchMs = nowMs;
  }

  public ControlAction tick1s(long nowMs) {
    if (pendingTimerOff) {
      if (relayOnline) {
        pendingTimerOff = false;
        if (relayIsOn) {
          hasSwitched = true;
          lastSwitchMs = nowMs;
          return ControlAction.TURN_OFF;
        }
      }
      return ControlAction.NONE;
    }

    if (timerRemainingSeconds > 0) {
      timerRemainingSeconds--;
      if (timerRemainingSeconds == 0) {
        autoEnabled = false;
        return requestTimerOff(nowMs);
      }
    }

    return autoEnabled ? evaluateHysteresis(nowMs) : ControlAction.NONE;
  }

  public void syncTimerRemainingSeconds(int remainingSeconds) {
    timerRemainingSeconds = Math.max(0, Math.min(MAX_TIMER_SECONDS, remainingSeconds));
    if (timerRemainingSeconds > 0) {
      pendingTimerOff = false;
    }
  }

  public String formatTimer() {
    if (timerRemainingSeconds <= 0) {
      return "TIMER: AUS";
    }
    int totalMin = (timerRemainingSeconds + 59) / 60;
    int hours = totalMin / 60;
    int mins = totalMin % 60;
    return String.format("TIMER: %02d:%02d", hours, mins);
  }

  private static double clampTarget(double v) {
    if (!Double.isFinite(v)) {
      return DEFAULT_TARGET_C;
    }
    return Math.max(MIN_TARGET_C, Math.min(MAX_TARGET_C, v));
  }

  private static double clampHysteresis(double v) {
    if (!Double.isFinite(v)) {
      return DEFAULT_HYSTERESIS_C;
    }
    return Math.max(MIN_HYSTERESIS_C, Math.min(MAX_HYSTERESIS_C, v));
  }

  private ControlAction requestTimerOff(long nowMs) {
    if (!relayOnline) {
      pendingTimerOff = true;
      return ControlAction.NONE;
    }
    pendingTimerOff = false;
    if (relayIsOn) {
      hasSwitched = true;
      lastSwitchMs = nowMs;
      return ControlAction.TURN_OFF;
    }
    return ControlAction.NONE;
  }

  private ControlAction evaluateHysteresis(long nowMs) {
    if (!autoEnabled || !relayOnline || !hasTemp) {
      return ControlAction.NONE;
    }
    long elapsed = nowMs - lastSwitchMs;
    if (hasSwitched && elapsed >= 0 && elapsed < COOLDOWN_MS) {
      return ControlAction.NONE;
    }
    double onThresh = targetC - hysteresisC;
    double offThresh = targetC + hysteresisC;
    if (!relayIsOn && currentTempC <= onThresh + HYSTERESIS_EPS) {
      hasSwitched = true;
      lastSwitchMs = nowMs;
      return ControlAction.TURN_ON;
    }
    if (relayIsOn && currentTempC >= offThresh - HYSTERESIS_EPS) {
      hasSwitched = true;
      lastSwitchMs = nowMs;
      return ControlAction.TURN_OFF;
    }
    return ControlAction.NONE;
  }
}
