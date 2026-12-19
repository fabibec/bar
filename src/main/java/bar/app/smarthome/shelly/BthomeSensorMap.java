package bar.app.smarthome.shelly;

/** Immutable mapping of discovered BTHome dynamic sensor keys from Shelly.GetComponents. */
public record BthomeSensorMap(String temperatureKey, String humidityKey, String batteryKey) {

  public static BthomeSensorMap empty() {
    return new BthomeSensorMap(null, null, null);
  }

  public BthomeSensorMap withTemperatureKey(String key) {
    return new BthomeSensorMap(key, humidityKey, batteryKey);
  }

  public BthomeSensorMap withHumidityKey(String key) {
    return new BthomeSensorMap(temperatureKey, key, batteryKey);
  }

  public BthomeSensorMap withBatteryKey(String key) {
    return new BthomeSensorMap(temperatureKey, humidityKey, key);
  }
}
