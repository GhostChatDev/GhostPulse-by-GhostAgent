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

-- true for the quick re-checks that confirm a failure; uptime counts only the scheduled check of each slot.
ALTER TABLE checks ADD COLUMN IF NOT EXISTS confirm boolean NOT NULL DEFAULT false;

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

-- Email retry bookkeeping: how many sends were tried and when the last one started.
ALTER TABLE alerts ADD COLUMN IF NOT EXISTS attempts integer NOT NULL DEFAULT 0;
ALTER TABLE alerts ADD COLUMN IF NOT EXISTS last_attempt_at timestamptz NOT NULL DEFAULT now();

-- Uptime % (24h, 7d, 30d) and average response time for one monitor, as of a given moment.
CREATE OR REPLACE FUNCTION monitor_uptime(p_monitor_id integer, p_at timestamptz)
RETURNS TABLE (up24 numeric, up7 numeric, up30 numeric, avg24 numeric, avg30 numeric, n30 bigint)
LANGUAGE sql STABLE AS $$
  SELECT
    100.0 * avg(c.ok::int) FILTER (WHERE c.checked_at > p_at - interval '24 hours'),
    100.0 * avg(c.ok::int) FILTER (WHERE c.checked_at > p_at - interval '7 days'),
    100.0 * avg(c.ok::int),
    avg(c.response_ms) FILTER (WHERE c.status_code IS NOT NULL AND c.checked_at > p_at - interval '24 hours'),
    avg(c.response_ms) FILTER (WHERE c.status_code IS NOT NULL),
    count(*)
  FROM checks c
  WHERE c.monitor_id = p_monitor_id AND NOT c.confirm
    AND c.checked_at > p_at - interval '30 days' AND c.checked_at <= p_at
$$;

-- One row: the owner's password hash, set on first sign-in when DASHBOARD_PASSWORD is not configured.
CREATE TABLE IF NOT EXISTS owner (
  id integer PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  password_hash text NOT NULL,
  session_secret text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
