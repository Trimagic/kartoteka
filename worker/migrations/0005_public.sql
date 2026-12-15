-- Публичные подборки: пользователь сам решает, показывать ли свою картотеку другим.
-- public_id — случайный адрес подборки (Telegram ID наружу не отдаём).
ALTER TABLE users ADD COLUMN is_public INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN public_id TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS users_public_id ON users (public_id);
