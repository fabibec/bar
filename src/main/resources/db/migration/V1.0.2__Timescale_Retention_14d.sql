-- V1.0.2__Timescale_Retention_14d.sql
-- Keep 14 days of raw/compressed telemetry in TimescaleDB hypertables.

SELECT add_retention_policy('climate_sensor_state', INTERVAL '14 days', if_not_exists => true);
SELECT add_retention_policy('switch_state', INTERVAL '14 days', if_not_exists => true);
