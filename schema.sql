DROP TABLE IF EXISTS Images;

DROP INDEX IF EXISTS NameIndex;

CREATE TABLE
  IF NOT EXISTS Images (
    id TEXT PRIMARY KEY,
    name TEXT UNIQUE NOT NULL,
    description TEXT NOT NULL,
    content_type TEXT,
    hidden INTEGER NOT NULL DEFAULT 0,
    stack TEXT,
    stack_position INTEGER,
    rotation INTEGER NOT NULL DEFAULT 0,
    taken_on TEXT,
    location TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

CREATE INDEX IF NOT EXISTS NameIndex ON Images (name);