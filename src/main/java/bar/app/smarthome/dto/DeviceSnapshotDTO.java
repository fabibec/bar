package bar.app.smarthome.dto;

import java.time.Instant;

public record DeviceSnapshotDTO(
    String type,
    boolean relayOnline,
    boolean relayOn,
    String lastError,
    Double temperature,
    Integer humidity,
    Integer battery,
    String trend,
    boolean autoEnabled,
    double targetTemperature,
    double hysteresisC,
    int timerRemainingSeconds,
    boolean timerActive,
    String shutdownTime,
    Instant updatedAt) {}
