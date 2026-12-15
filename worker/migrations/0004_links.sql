-- Дополнительные ссылки карточки (основная остаётся в url): JSON-массив строк
ALTER TABLE items ADD COLUMN links TEXT NOT NULL DEFAULT '[]';
