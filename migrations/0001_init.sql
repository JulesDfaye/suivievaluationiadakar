-- Schéma initial : comptes, saisies, statuts, paramètres, journal
CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE COLLATE NOCASE,
  role TEXT NOT NULL CHECK (role IN ('admin','ief')),
  ief TEXT,
  salt TEXT NOT NULL,
  hash TEXT NOT NULL,
  iter INTEGER NOT NULL DEFAULT 100000,
  active INTEGER NOT NULL DEFAULT 1,
  must_change INTEGER NOT NULL DEFAULT 0,
  fails INTEGER NOT NULL DEFAULT 0,
  tv INTEGER NOT NULL DEFAULT 0,
  last_login TEXT,
  created_at TEXT NOT NULL,
  CHECK ((role = 'admin' AND ief IS NULL) OR (role = 'ief' AND ief IS NOT NULL))
);

CREATE TABLE data (
  ief TEXT NOT NULL,
  period TEXT NOT NULL,
  disc INTEGER NOT NULL CHECK (disc BETWEEN 0 AND 2),
  vals TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  PRIMARY KEY (ief, period, disc)
);
CREATE INDEX idx_data_period ON data (period);

CREATE TABLE status (
  ief TEXT NOT NULL,
  period TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('brouillon','soumis','validé')),
  updated_at TEXT NOT NULL,
  updated_by TEXT NOT NULL,
  PRIMARY KEY (ief, period)
);

CREATE TABLE settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE audit (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  t TEXT NOT NULL,
  actor TEXT NOT NULL,
  msg TEXT NOT NULL
);
