-- Версия 1.3: вход через Telegram, у каждого пользователя своя картотека.
-- Ключ таблицы меняется на (user_id, id), поэтому таблицу пересоздаём.

CREATE TABLE items_new (
  user_id     TEXT NOT NULL DEFAULT '',
  id          TEXT NOT NULL,
  title       TEXT NOT NULL,
  kind        TEXT NOT NULL DEFAULT 'series',
  status      TEXT NOT NULL DEFAULT 'planned',
  rating      INTEGER,
  season      INTEGER NOT NULL DEFAULT 0,
  episode     INTEGER NOT NULL DEFAULT 0,
  year        INTEGER,
  tags        TEXT NOT NULL DEFAULT '[]',
  url         TEXT NOT NULL DEFAULT '',
  notes       TEXT NOT NULL DEFAULT '',
  poster      TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  deleted     INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, id)
);

INSERT INTO items_new (user_id, id, title, kind, status, rating, season, episode, year, tags, url, notes, poster, description, created_at, updated_at, deleted)
SELECT '', id, title, kind, status, rating, season, episode, year, tags, url, notes, poster, description, created_at, updated_at, deleted
FROM items;

DROP TABLE items;
ALTER TABLE items_new RENAME TO items;

CREATE TABLE IF NOT EXISTS users (
  id          TEXT PRIMARY KEY,
  first_name  TEXT NOT NULL DEFAULT '',
  last_name   TEXT NOT NULL DEFAULT '',
  username    TEXT NOT NULL DEFAULT '',
  photo_url   TEXT NOT NULL DEFAULT '',
  created_at  INTEGER NOT NULL,
  last_login  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash  TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL,
  created_at  INTEGER NOT NULL,
  last_used   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions (user_id);
