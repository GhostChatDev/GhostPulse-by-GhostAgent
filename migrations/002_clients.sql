-- Agencies: every monitor can belong to a client. A monitor with no client shows under "No client".
CREATE TABLE IF NOT EXISTS clients (
  id serial PRIMARY KEY,
  name text NOT NULL,
  slug text NOT NULL UNIQUE,
  logo_url text,
  accent text CHECK (accent IS NULL OR accent ~ '^#[0-9A-Fa-f]{6}$'),
  contact_email text,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Deleting a client keeps its monitors: they move to "No client".
ALTER TABLE monitors ADD COLUMN IF NOT EXISTS client_id integer REFERENCES clients(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS monitors_client ON monitors (client_id);
