CREATE TABLE IF NOT EXISTS monitors (
  id serial PRIMARY KEY,
  name text NOT NULL,
  url text NOT NULL,
  interval_sec integer NOT NULL DEFAULT 300 CHECK (interval_sec >= 60),
  expected_status integer NOT NULL DEFAULT 200,
  keyword text,
  paused boolean NOT NULL DEFAULT false,
  state text NOT NULL DEFAULT 'unknown',
  consecutive_failures integer NOT NULL DEFAULT 0,
  next_check_at timestamptz NOT NULL DEFAULT now(),
  last_checked_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS checks (
  id bigserial PRIMARY KEY,
  monitor_id integer NOT NULL REFERENCES monitors(id) ON DELETE CASCADE,
  checked_at timestamptz NOT NULL DEFAULT now(),
  ok boolean NOT NULL,
  status_code integer,
  response_ms integer,
  keyword_found boolean,
  error text
);

CREATE INDEX IF NOT EXISTS checks_monitor_time ON checks (monitor_id, checked_at DESC);

CREATE TABLE IF NOT EXISTS alerts (
  id bigserial PRIMARY KEY,
  monitor_id integer REFERENCES monitors(id) ON DELETE SET NULL,
  monitor_name text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('down', 'recovery')),
  created_at timestamptz NOT NULL DEFAULT now(),
  delivered boolean NOT NULL DEFAULT false,
  detail text
);

CREATE INDEX IF NOT EXISTS alerts_time ON alerts (created_at DESC);

-- One row: the owner's password hash, set on first sign-in when DASHBOARD_PASSWORD is not configured.
CREATE TABLE IF NOT EXISTS owner (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  password_hash text NOT NULL,
  session_secret text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
