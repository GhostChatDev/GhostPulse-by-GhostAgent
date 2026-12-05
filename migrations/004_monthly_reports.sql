CREATE TABLE IF NOT EXISTS monthly_reports (
  client_id integer NOT NULL REFERENCES clients(id) ON DELETE CASCADE,
  month text NOT NULL,
  body text NOT NULL,
  sent_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (client_id, month)
);
