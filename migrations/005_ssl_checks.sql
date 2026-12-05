CREATE TABLE IF NOT EXISTS ssl_checks (
  monitor_id integer PRIMARY KEY REFERENCES monitors(id) ON DELETE CASCADE,
  checked_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL,
  warned_expiry timestamptz
);
