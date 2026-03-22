package bar.app.smarthome.entity;

import java.util.Map;

public record ShellyCommand(int id, String src, String method, Map<String, Object> params) {
    public ShellyCommand(String method, Map<String, Object> params) {
        this(1, "bar/interior", method, params);
    }

    public static ShellyCommand switchOn() {
        return new ShellyCommand("Switch.Set", Map.of("id", 0, "on", true));
    }

    public static ShellyCommand switchOff() {
        return new ShellyCommand("Switch.Set", Map.of("id", 0, "on", false));
    }

    public static ShellyCommand getStatus() {
        return new ShellyCommand("Switch.GetStatus", Map.of("id", 0));
    }
}
