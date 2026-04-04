-- V1.0.0__Initial_Setup.sql

-- 1. Create the specific sequences for Panache Entities
CREATE SEQUENCE switch_state_SEQ START WITH 1 INCREMENT BY 50;
CREATE SEQUENCE climate_sensor_state_SEQ START WITH 1 INCREMENT BY 50;

-- 2. Create the simple Switch Table (Notice the composite primary key at the bottom)
CREATE TABLE switch_state (
    id BIGINT,
    recorded_at TIMESTAMPTZ NOT NULL,
    location TEXT,
    is_on BOOLEAN NOT NULL,
    PRIMARY KEY (id, recorded_at)
);

-- 3. Create the simple Climate Table (Notice the composite primary key at the bottom)
CREATE TABLE climate_sensor_state (
    id BIGINT,
    recorded_at TIMESTAMPTZ NOT NULL,
    location TEXT,
    temperature DOUBLE PRECISION,
    humidity INTEGER,
    battery INTEGER,
    PRIMARY KEY (id, recorded_at)
);

-- 4. Convert both to Timescale Hypertables
SELECT create_hypertable('switch_state', 'recorded_at');
SELECT create_hypertable('climate_sensor_state', 'recorded_at');
