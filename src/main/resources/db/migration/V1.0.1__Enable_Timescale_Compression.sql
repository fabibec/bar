-- V1.0.1__Enable_Timescale_Compression.sql

-- 1. Enable compression on the Climate table
-- We segment by 'location' so that the Gorilla compression algorithm
-- knows to compress the living room sensor data separately from the bedroom sensor data.
ALTER TABLE climate_sensor_state SET (
    timescaledb.compress,
    timescaledb.compress_segmentby = 'location, id',
    timescaledb.compress_orderby = 'recorded_at DESC'
);

-- 2. Enable compression on the Switch table
ALTER TABLE switch_state SET (
    timescaledb.compress,
    timescaledb.compress_segmentby = 'location, id',
    timescaledb.compress_orderby = 'recorded_at DESC'
);

-- 3. Add the automatic compression policies
-- This tells TimescaleDB: "Every night, wake up, look for data older than 7 days,
-- and crush it down into the compressed columnar format."
SELECT add_compression_policy('climate_sensor_state', INTERVAL '7 days');
SELECT add_compression_policy('switch_state', INTERVAL '7 days');
