package bar.app.smarthome.dto;

import io.quarkus.runtime.annotations.RegisterForReflection;
import java.time.Instant;

@RegisterForReflection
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
