package bar.app.smarthome.boundary;

import org.eclipse.microprofile.reactive.messaging.Incoming;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;

import bar.app.smarthome.entity.ClimateSensorState;
import bar.app.smarthome.service.DeviceService;
import jakarta.enterprise.context.ApplicationScoped;
import jakarta.inject.Inject;

@ApplicationScoped
public class MqttReceiver {

    @Inject
    DeviceService deviceService;

    @Inject
    ObjectMapper mapper;

    // Door 1: Push events
    @Incoming("shelly-status-in")
    public void onSwitchPush(byte[] rawBytes) {
        try {
            JsonNode root = mapper.readTree(rawBytes);
            if (root.has("output")) {
                deviceService.processSwitchUpdate("bar", root.get("output").asBoolean());
            }
        } catch (Exception ignored) {}
    }

    // Door 2: RPC Responses
    @Incoming("shelly-rpc-in")
    public void onRpcResponse(byte[] rawBytes) {
        try {
            JsonNode root = mapper.readTree(rawBytes);
            if (root.has("result") && root.get("result").has("output")) {
                deviceService.processSwitchUpdate("bar", root.get("result").get("output").asBoolean());
            }
        } catch (Exception ignored) {}
    }

    // Door 3: Climate
    @Incoming("climate-in")
    public void onClimatePush(byte[] rawBytes) {
        try {
            ClimateSensorState state = mapper.readValue(rawBytes, ClimateSensorState.class);
            deviceService.processClimateUpdate("bar", state);
        } catch (Exception ignored) {}
    }
}
