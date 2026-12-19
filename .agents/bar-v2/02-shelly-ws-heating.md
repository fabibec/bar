# 02-shelly-ws-heating: Direct Shelly WebSocket RPC & Heating Controller

**TL;DR:** Replaced the legacy MQTT path with a direct Shelly 1 Gen4 WebSocket RPC client, strict boundary parser, deterministic heating hysteresis/timer state machine, persistent `HeatingConfig`, live WebSocket control, and 14-day history API.

## What changed
- Added `ShellyRpcParser` (strict IPv4 check, `16_384`-byte UTF-8 frame limit, depth `<= 12` pre-scan, Jackson 3 strict parse, BTHome `obj_id` discovery, finite sensor bounds).
- Added `ShellyWsClient` (JDK `WebSocket`, idle when disabled/empty IP, fail-fast on invalid IPv4 when enabled, fragmented frame reassembly, exponential backoff reconnect, `was_on` ack correlation).
- Added pure `HeatingController` with full `heating_controller.h` parity (hysteresis, 60 s cooldown, 12 h timer, manual toggle override, offline `pendingTimerOff`).
- Updated `ClimateSensorState` & `SwitchState` to composite PK `(id, recorded_at)`, removed broken `cleanUp()`, fixed °C/h trend slope (`±0.3 °C/h`), and added `HeatingConfig`.
- Added `DeviceService`, `DeviceWebSocket` (`/ws/devices`), `HeatingResource` (`/api/heating`), and `HistoryResource` (`/api/history?hours=1..336` downsampled to `<= 400` climate points).

## Diagram
```mermaid
flowchart LR
  S[Shelly 1 Gen4 ws://ip/rpc] --> C[ShellyWsClient]
  C --> P[ShellyRpcParser]
  P --> D[DeviceService]
  D <--> H[HeatingController]
  D --> DB[(Timescale / PG)]
  D --> WS[/ws/devices]
  API[/api/heating & /api/history] --> D
```

## Assumptions
| Assumed | Why | If wrong / how to check |
|---|---|---|
| `MAX_FRAME_BYTES = 16_384`, temp bounds `[-40, 80]` °C | Explicitly required by task contract (stricter than `shelly_rpc.h` `8_192` / `[-50, 120]`) | Edit constants in `ShellyRpcParser.java` |
| Out-of-range BTHome numbers are dropped (keeping valid relay fields); wrong JSON types return `INVALID_FIELD_TYPE` | Prevents one bad sensor sample from blocking relay updates | Adjust `readTempValue`/`readHumidityValue`/`readBatterySensorValue` |
| `heating_config.id` mapped as `BIGINT` (`Long`), `shutdown_time` `VARCHAR(5)` default `"03:00"` | Verified directly against `V2.0.0__Bar_Core_Schema.sql` | Change in `HeatingConfig.java` if schema changes |
| `toggle`/`setRelay` return HTTP `503` when Shelly is offline | Avoids faking relay switches or corrupting cooldown state | Adjust `DeviceService.toggle`/`setRelay` |
| Daily `shutdownTime` uses JVM default `ZoneId` | No timezone config key exists in `AppConfig` | Add `app.shelly.timezone` if container runs UTC |
| `DeviceService` persists climate rows on each push, deduplicates switch changes | Matches BTHome event-driven updates and avoids redundant switch rows | Add throttle in `DeviceService.onWsUpdate` if sensor is noisy |

## Files & tests
- `src/main/java/bar/app/smarthome/shelly/*` - `BthomeSensorMap`, `ShellyRpcParser`, `ShellyWsClient`.
- `src/main/java/bar/app/smarthome/heating/HeatingController.java` - Deterministic state machine.
- `src/main/java/bar/app/smarthome/entity/*` - `ClimateSensorState`, `SwitchState`, `HeatingConfig`.
- `src/main/java/bar/app/smarthome/dto/*` - `DeviceSnapshotDTO`, `HistoryResponseDTO`, `HeatingRequests`, `WsCommand`.
- `src/main/java/bar/app/smarthome/service/DeviceService.java` - Orchestration, 1 s tick, daily shutdown, DB writes.
- `src/main/java/bar/app/smarthome/api/*` - `DeviceWebSocket`, `HeatingResource`, `HistoryResource`.
- Tests: `ShellyRpcParserTest`, `ShellyRpcParserPropertyTest`, `ShellyWsClientTest`, `HeatingControllerTest`, `HeatingControllerPropertyTest`, `HistoryAndHeatingResourceTest` (unit + `jqwik` covering IPv4/URL injection, oversized/UTF-8 frames, depth DoS, non-finite/out-of-range numbers, RPC errors, hysteresis/cooldown/timer invariants, config bounds, `shutdownTime` regex, `hours` validation, downsampling, trend slope, WS commands).
