-- Схема для новой установки (уже созданную базу обновляют файлы из migrations/).

-- Карточки. У каждого пользователя свои: ключ — (user_id, id).
-- user_id = '' — записи владельца, вошедшего по ключу API_TOKEN.
-- deleted = 1 — запись удалена (нужно, чтобы удаление дошло до всех устройств
-- и старая копия не «воскресила» её).
CREATE TABLE IF NOT EXISTS items (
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
  links       TEXT NOT NULL DEFAULT '[]',
  notes       TEXT NOT NULL DEFAULT '',
  poster      TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  created_at  INTEGER NOT NULL,
  updated_at  INTEGER NOT NULL,
  deleted     INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (user_id, id)
);

-- Пользователи, вошедшие через Telegram (id — Telegram ID)
CREATE TABLE IF NOT EXISTS users (
  id          TEXT PRIMARY KEY,
  first_name  TEXT NOT NULL DEFAULT '',
  last_name   TEXT NOT NULL DEFAULT '',
  username    TEXT NOT NULL DEFAULT '',
  photo_url   TEXT NOT NULL DEFAULT '',
  created_at  INTEGER NOT NULL,
  last_login  INTEGER NOT NULL,
  is_public   INTEGER NOT NULL DEFAULT 0,  -- 1 — картотека видна всем в «Подборках»
  public_id   TEXT                          -- случайный адрес подборки
);
CREATE UNIQUE INDEX IF NOT EXISTS users_public_id ON users (public_id);

-- Сессии: храним только SHA-256 от токена, сам токен знает только расширение
CREATE TABLE IF NOT EXISTS sessions (
  token_hash  TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL,
  created_at  INTEGER NOT NULL,
  last_used   INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions (user_id);
-- Бот: разобранная ссылка ждёт решения пользователя («добавить ссылку к похожей» или «добавить отдельно»)
CREATE TABLE IF NOT EXISTS bot_pending (
  key         TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL,
  data        TEXT NOT NULL,
  created_at  INTEGER NOT NULL
);
