ALTER TABLE clients ADD COLUMN IF NOT EXISTS webhook_url text;
CREATE TABLE IF NOT EXISTS alert_deliveries (
  alert_id bigint NOT NULL REFERENCES alerts(id) ON DELETE CASCADE,
  channel text NOT NULL CHECK (channel IN ('email', 'webhook')),
  delivered_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (alert_id, channel)
);
