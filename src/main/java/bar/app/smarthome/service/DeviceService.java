package bar.app.smarthome.service;

import org.eclipse.microprofile.reactive.messaging.Channel;
import org.eclipse.microprofile.reactive.messaging.Emitter;

import bar.app.smarthome.boundary.DeviceWebSocket;
import bar.app.smarthome.entity.ClimateSensorState;
import bar.app.smarthome.entity.ShellyCommand;
import bar.app.smarthome.entity.SwitchState;
import io.quarkus.websockets.next.WebSocketConnection;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;
import jakarta.transaction.Transactional;
import com.fasterxml.jackson.databind.ObjectMapper;

@ApplicationScoped
public class DeviceService {

    @Inject
    DeviceWebSocket webSocket;

    @Inject
    ObjectMapper mapper;

    @Inject
    @Channel("shelly-command-out")
    Emitter<ShellyCommand> mqttEmitter;

    @Transactional
    public void processSwitchUpdate(String location, boolean isNowOn) {
        var lastState = SwitchState.getLatest(location);

        // Deduplication: Stop right here if nothing actually changed
        if (lastState != null && lastState.isOn == isNowOn) {
            return;
        }

        // It's a new state! Save it and broadcast it.
        var newState = new SwitchState();
        newState.location = location;
        newState.isOn = isNowOn;
        newState.persist();

        webSocket.broadcast(newState);
    }

    @Transactional
    public void processClimateUpdate(String location, ClimateSensorState state) {
        state.location = location;
        state.persist(); // TimescaleDB
        state.calculateAndSetTrend();
        webSocket.broadcast(state);
    }

    @Transactional
    public void syncUiOnConnect(WebSocketConnection newConnection) {
        // Query TimescaleDB for the absolute latest state
        var lastSwitch = SwitchState.getLatest("bar");
        var lastClimate = ClimateSensorState.getLatest("bar");

        try {
            // Send it ONLY to the user who just connected
            if (lastSwitch != null) newConnection.sendTextAndAwait(mapper.writeValueAsString(lastSwitch));
            if (lastClimate != null) newConnection.sendTextAndAwait(mapper.writeValueAsString(lastClimate));
        } catch (Exception e) {
            e.printStackTrace();
        }

        // Fallback: If the database is literally empty (first boot ever), ask the Shelly
        if (lastSwitch == null) {
            mqttEmitter.send(ShellyCommand.getStatus());
        }
    }

    public void turnOnHeater(String location) {
        mqttEmitter.send(ShellyCommand.switchOn());
    }

    public void turnOffHeater(String location) {
        mqttEmitter.send(ShellyCommand.switchOff());
    }
}
