package bar.app.smarthome.heating;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

import bar.app.smarthome.heating.HeatingController.ControlAction;
import net.jqwik.api.ForAll;
import net.jqwik.api.Property;
import net.jqwik.api.constraints.IntRange;

class HeatingControllerPropertyTest {

  @Property(tries = 500)
  void targetAndHysteresisAlwaysStayWithinBounds(
      @ForAll double target, @ForAll double hysteresis, @ForAll double delta) {
    HeatingController ctrl = new HeatingController();
    ctrl.configure(target, hysteresis);
    assertTrue(ctrl.targetC() >= HeatingController.MIN_TARGET_C);
    assertTrue(ctrl.targetC() <= HeatingController.MAX_TARGET_C);
    assertTrue(ctrl.hysteresisC() >= HeatingController.MIN_HYSTERESIS_C);
    assertTrue(ctrl.hysteresisC() <= HeatingController.MAX_HYSTERESIS_C);

    ctrl.adjustTarget(delta, 100_000L);
    assertTrue(Double.isFinite(ctrl.targetC()));
    assertTrue(ctrl.targetC() >= HeatingController.MIN_TARGET_C);
    assertTrue(ctrl.targetC() <= HeatingController.MAX_TARGET_C);
  }

  @Property(tries = 300)
  void timerNeverExceedsMaxOrGoesNegative(
      @ForAll @IntRange(min = -20, max = 20) int h1,
      @ForAll @IntRange(min = -20, max = 20) int h2,
      @ForAll @IntRange(min = -100, max = 100_000) int sync) {
    HeatingController ctrl = new HeatingController();
    ctrl.onRelayState(true, false, 0L);
    ctrl.adjustTimerHours(h1, 1_000L);
    assertTrue(ctrl.timerRemainingSeconds() >= 0);
    assertTrue(ctrl.timerRemainingSeconds() <= HeatingController.MAX_TIMER_SECONDS);

    ctrl.adjustTimerHours(h2, 2_000L);
    assertTrue(ctrl.timerRemainingSeconds() >= 0);
    assertTrue(ctrl.timerRemainingSeconds() <= HeatingController.MAX_TIMER_SECONDS);

    ctrl.syncTimerRemainingSeconds(sync);
    assertTrue(ctrl.timerRemainingSeconds() >= 0);
    assertTrue(ctrl.timerRemainingSeconds() <= HeatingController.MAX_TIMER_SECONDS);
  }

  @Property(tries = 300)
  void cooldownInvariantNeverViolated(@ForAll @IntRange(min = 0, max = 59_999) int elapsedMs) {
    HeatingController ctrl = new HeatingController();
    ctrl.configure(21.0, 0.5);
    ctrl.onRelayState(true, false, 0L);
    ctrl.onTemperature(10.0, 0L);
    assertEquals(ControlAction.TURN_ON, ctrl.setAutoEnabled(true, 1_000L));

    ctrl.onRelayState(true, true, 1_000L);
    assertEquals(ControlAction.NONE, ctrl.onTemperature(30.0, 1_000L + elapsedMs));
  }
}
