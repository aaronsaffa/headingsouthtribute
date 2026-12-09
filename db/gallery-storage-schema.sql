CREATE TABLE IF NOT EXISTS gallery_storage_lock (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  token TEXT NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS gallery_cleanup (
  object_key TEXT PRIMARY KEY,
  requested_at TEXT NOT NULL,
  last_error TEXT
);
