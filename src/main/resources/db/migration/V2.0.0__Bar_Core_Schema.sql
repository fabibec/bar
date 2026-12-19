-- V2.0.0__Bar_Core_Schema.sql
-- Core schema for heating configuration, users/roles, drinks, invoices, payments, outbox, activity log, and settings.

CREATE TABLE heating_config (
    id BIGINT PRIMARY KEY,
    auto_enabled BOOLEAN NOT NULL DEFAULT false,
    target_temperature DOUBLE PRECISION NOT NULL DEFAULT 21.0
        CHECK (target_temperature BETWEEN 10.0 AND 30.0),
    hysteresis_c DOUBLE PRECISION NOT NULL DEFAULT 0.5
        CHECK (hysteresis_c BETWEEN 0.1 AND 3.0),
    timer_ends_at TIMESTAMPTZ,
    shutdown_time VARCHAR(5) NOT NULL DEFAULT '03:00',
    updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

INSERT INTO heating_config (id) VALUES (1) ON CONFLICT (id) DO NOTHING;

CREATE TABLE app_user (
    id BIGSERIAL PRIMARY KEY,
    oidc_sub TEXT UNIQUE,
    username TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    email TEXT,
    avatar_color TEXT NOT NULL DEFAULT '#007AFF',
    active BOOLEAN NOT NULL DEFAULT true,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE app_user_role (
    user_id BIGINT NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    role TEXT NOT NULL
        CHECK (role IN ('pending', 'member', 'smarthome', 'treasurer', 'kiosk', 'admin')),
    PRIMARY KEY (user_id, role)
);

CREATE TABLE drink_category (
    id BIGSERIAL PRIMARY KEY,
    name TEXT NOT NULL UNIQUE,
    color TEXT NOT NULL DEFAULT '#007AFF',
    sort_order INT NOT NULL DEFAULT 0
);

CREATE TABLE drink (
    id BIGSERIAL PRIMARY KEY,
    category_id BIGINT REFERENCES drink_category(id) ON DELETE SET NULL,
    name TEXT NOT NULL,
    price_cents INT NOT NULL CHECK (price_cents > 0 AND price_cents <= 100000),
    icon TEXT,
    active BOOLEAN NOT NULL DEFAULT true,
    sort_order INT NOT NULL DEFAULT 0
);

CREATE TABLE invoice (
    id BIGSERIAL PRIMARY KEY,
    invoice_number TEXT NOT NULL UNIQUE,
    user_id BIGINT NOT NULL REFERENCES app_user(id),
    status TEXT NOT NULL CHECK (status IN ('OPEN', 'PAID', 'VOID')),
    total_cents INT NOT NULL CHECK (total_cents >= 0),
    due_date DATE NOT NULL,
    note TEXT,
    email_status TEXT NOT NULL DEFAULT 'NOT_SENT'
        CHECK (email_status IN ('NOT_SENT', 'QUEUED', 'SENT', 'FAILED')),
    email_sent_at TIMESTAMPTZ,
    created_by BIGINT REFERENCES app_user(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    voided_at TIMESTAMPTZ,
    voided_by BIGINT REFERENCES app_user(id)
);

CREATE TABLE drink_entry (
    id BIGSERIAL PRIMARY KEY,
    target_user_id BIGINT NOT NULL REFERENCES app_user(id),
    actor_user_id BIGINT NOT NULL REFERENCES app_user(id),
    drink_id BIGINT REFERENCES drink(id) ON DELETE SET NULL,
    label TEXT NOT NULL,
    quantity INT NOT NULL CHECK (quantity <> 0 AND quantity BETWEEN -20 AND 20),
    unit_price_cents INT NOT NULL CHECK (unit_price_cents > 0 AND unit_price_cents <= 100000),
    total_cents INT NOT NULL,
    source TEXT NOT NULL CHECK (source IN ('APP', 'KIOSK')),
    note TEXT,
    invoice_id BIGINT REFERENCES invoice(id) ON DELETE SET NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    deleted_at TIMESTAMPTZ,
    deleted_by BIGINT REFERENCES app_user(id)
);

CREATE TABLE payment (
    id BIGSERIAL PRIMARY KEY,
    invoice_id BIGINT NOT NULL REFERENCES invoice(id) ON DELETE CASCADE,
    amount_cents INT NOT NULL CHECK (amount_cents > 0),
    method TEXT NOT NULL DEFAULT 'PAYPAL',
    note TEXT,
    recorded_by BIGINT REFERENCES app_user(id),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE email_outbox (
    id BIGSERIAL PRIMARY KEY,
    invoice_id BIGINT REFERENCES invoice(id) ON DELETE SET NULL,
    recipient_email TEXT NOT NULL,
    subject TEXT NOT NULL,
    html_body TEXT NOT NULL,
    text_body TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('QUEUED', 'SENT', 'FAILED')),
    error_message TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    sent_at TIMESTAMPTZ
);

CREATE TABLE activity_log (
    id BIGSERIAL PRIMARY KEY,
    category TEXT NOT NULL
        CHECK (category IN ('DRINK', 'INVOICE', 'PAYMENT', 'HEATING', 'USER', 'SYSTEM')),
    action TEXT NOT NULL,
    actor_user_id BIGINT REFERENCES app_user(id) ON DELETE SET NULL,
    target_user_id BIGINT REFERENCES app_user(id) ON DELETE SET NULL,
    summary TEXT NOT NULL,
    metadata_json TEXT,
    source TEXT NOT NULL DEFAULT 'APP' CHECK (source IN ('APP', 'KIOSK', 'SYSTEM')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE bar_settings (
    id INT PRIMARY KEY CHECK (id = 1),
    bar_name TEXT NOT NULL DEFAULT 'Die Bar',
    paypal_me_template TEXT NOT NULL DEFAULT '',
    iban TEXT NOT NULL DEFAULT '',
    account_holder TEXT NOT NULL DEFAULT '',
    invoice_due_days INT NOT NULL DEFAULT 14 CHECK (invoice_due_days BETWEEN 1 AND 90),
    email_from_name TEXT NOT NULL DEFAULT 'Die Bar Kasse',
    email_intro TEXT NOT NULL DEFAULT 'Hier ist deine aktuelle Getränkeabrechnung.',
    kiosk_pin_hash TEXT
);

CREATE INDEX idx_drink_entry_target_created ON drink_entry (target_user_id, created_at DESC);
CREATE INDEX idx_drink_entry_invoice ON drink_entry (invoice_id);
CREATE INDEX idx_activity_log_created ON activity_log (created_at DESC);
CREATE INDEX idx_invoice_user_status ON invoice (user_id, status);
CREATE INDEX idx_payment_invoice ON payment (invoice_id);
CREATE INDEX idx_email_outbox_created ON email_outbox (created_at DESC);
