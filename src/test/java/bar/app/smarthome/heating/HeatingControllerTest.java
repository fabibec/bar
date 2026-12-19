package bar.app.smarthome.heating;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import bar.app.smarthome.heating.HeatingController.ControlAction;
import org.junit.jupiter.api.Test;

class HeatingControllerTest {

  @Test
  void clampsConfigAndHandlesNonFiniteValues() {
    HeatingController ctrl = new HeatingController();
    ctrl.configure(Double.NaN, Double.POSITIVE_INFINITY);
    assertEquals(HeatingController.DEFAULT_TARGET_C, ctrl.targetC());
    assertEquals(HeatingController.DEFAULT_HYSTERESIS_C, ctrl.hysteresisC());

    ctrl.configure(5.0, 0.01);
    assertEquals(HeatingController.MIN_TARGET_C, ctrl.targetC());
    assertEquals(HeatingController.MIN_HYSTERESIS_C, ctrl.hysteresisC());

    ctrl.configure(42.0, 9.0);
    assertEquals(HeatingController.MAX_TARGET_C, ctrl.targetC());
    assertEquals(HeatingController.MAX_HYSTERESIS_C, ctrl.hysteresisC());

    ctrl.setHysteresis(Double.NEGATIVE_INFINITY);
    assertEquals(HeatingController.DEFAULT_HYSTERESIS_C, ctrl.hysteresisC());
  }

  @Test
  void hysteresisAndCooldownWorkAccurately() {
    HeatingController ctrl = new HeatingController();
    ctrl.configure(21.0, 0.5);
    assertEquals(ControlAction.NONE, ctrl.onRelayState(true, false, 0L));
    assertEquals(ControlAction.NONE, ctrl.onTemperature(20.5, 0L)); // auto off
    assertEquals(ControlAction.TURN_ON, ctrl.setAutoEnabled(true, 1_000L));

    // Cooldown prevents immediate OFF even above threshold
    assertEquals(ControlAction.NONE, ctrl.onRelayState(true, true, 2_000L));
    assertEquals(ControlAction.NONE, ctrl.onTemperature(22.0, 50_000L));

    // After 60s cooldown passes, OFF triggers
    assertEquals(ControlAction.TURN_OFF, ctrl.onTemperature(21.5, 61_000L));
    assertEquals(ControlAction.NONE, ctrl.onRelayState(true, false, 62_000L));

    // Deadband holds steady
    assertEquals(ControlAction.NONE, ctrl.onTemperature(20.6, 125_000L));
    assertEquals(ControlAction.TURN_ON, ctrl.onTemperature(20.5005, 125_000L));
  }

  @Test
  void rejectsInvalidTemperatures() {
    HeatingController ctrl = new HeatingController();
    ctrl.configure(21.0, 0.5);
    ctrl.onRelayState(true, false, 0L);
    ctrl.setAutoEnabled(true, 0L);

    assertEquals(ControlAction.NONE, ctrl.onTemperature(Double.NaN, 100_000L));
    assertEquals(ControlAction.NONE, ctrl.onTemperature(Double.POSITIVE_INFINITY, 100_000L));
    assertEquals(ControlAction.NONE, ctrl.onTemperature(-40.1, 100_000L));
    assertEquals(ControlAction.NONE, ctrl.onTemperature(80.1, 100_000L));
    assertFalse(ctrl.hasTemp());
  }

  @Test
  void timerAddsUpTo12hAndTurnsOnWhenManualAndOffline() {
    HeatingController ctrl = new HeatingController();
    ctrl.onRelayState(true, false, 0L);
    assertEquals("TIMER: AUS", ctrl.formatTimer());

    assertEquals(ControlAction.TURN_ON, ctrl.adjustTimerHours(1, 1_000L));
    assertEquals(3600, ctrl.timerRemainingSeconds());
    assertEquals("TIMER: 01:00", ctrl.formatTimer());

    ctrl.onRelayState(true, true, 1_500L);
    assertEquals(ControlAction.NONE, ctrl.adjustTimerHours(20, 2_000L));
    assertEquals(HeatingController.MAX_TIMER_SECONDS, ctrl.timerRemainingSeconds());
    assertEquals("TIMER: 12:00", ctrl.formatTimer());

    ctrl.syncTimerRemainingSeconds(61);
    assertEquals("TIMER: 00:02", ctrl.formatTimer());
  }

  @Test
  void timerExpiryTurnsOffOnlineOrDefersWhenOffline() {
    HeatingController online = new HeatingController();
    online.onRelayState(true, true, 0L);
    online.setAutoEnabled(true, 0L);
    online.syncTimerRemainingSeconds(2);

    assertEquals(ControlAction.NONE, online.tick1s(1_000L));
    assertEquals(1, online.timerRemainingSeconds());
    assertEquals(ControlAction.TURN_OFF, online.tick1s(2_000L));
    assertFalse(online.isAutoEnabled());
    assertFalse(online.isTimerActive());

    HeatingController offline = new HeatingController();
    offline.onRelayState(false, true, 0L);
    offline.setAutoEnabled(true, 0L);
    offline.syncTimerRemainingSeconds(1);

    assertEquals(ControlAction.NONE, offline.tick1s(1_000L));
    assertTrue(offline.hasPendingTimerOff());
    assertFalse(offline.isAutoEnabled());

    // Once relay reconnects while still ON, next tick executes pending TURN_OFF
    offline.onRelayState(true, true, 5_000L);
    assertEquals(ControlAction.TURN_OFF, offline.tick1s(6_000L));
    assertFalse(offline.hasPendingTimerOff());
  }

  @Test
  void manualToggleDisablesAutoAndClearsActiveTimerWhenRelayWasOn() {
    HeatingController ctrl = new HeatingController();
    ctrl.onRelayState(true, true, 0L);
    ctrl.setAutoEnabled(true, 0L);
    ctrl.syncTimerRemainingSeconds(3600);

    ctrl.onManualToggle(10_000L);
    assertFalse(ctrl.isAutoEnabled());
    assertFalse(ctrl.isTimerActive());
    assertEquals(0, ctrl.timerRemainingSeconds());

    // When relay was OFF, manual toggle disables AUTO but keeps timer intact
    ctrl.onRelayState(true, false, 11_000L);
    ctrl.setAutoEnabled(true, 11_000L);
    ctrl.syncTimerRemainingSeconds(1800);
    ctrl.onManualToggle(12_000L);
    assertFalse(ctrl.isAutoEnabled());
    assertEquals(1800, ctrl.timerRemainingSeconds());
  }

  @Test
  void negativeTimerHoursClearsTimerAndRequestsOff() {
    HeatingController ctrl = new HeatingController();
    ctrl.onRelayState(true, true, 0L);
    ctrl.setAutoEnabled(true, 0L);
    ctrl.syncTimerRemainingSeconds(3600);

    assertEquals(ControlAction.TURN_OFF, ctrl.adjustTimerHours(-1, 5_000L));
    assertFalse(ctrl.isAutoEnabled());
    assertFalse(ctrl.isTimerActive());
  }

  @Test
  void externalRelayOffCancelsManualTimer() {
    HeatingController ctrl = new HeatingController();
    ctrl.onRelayState(true, true, 0L);
    ctrl.syncTimerRemainingSeconds(1800);
    ctrl.onRelayState(true, false, 1_000L);
    assertEquals(0, ctrl.timerRemainingSeconds());
    assertFalse(ctrl.isTimerActive());
  }
}
