-- Версия 1.1: тип (сериал/фильм), постер и описание
ALTER TABLE items ADD COLUMN kind TEXT NOT NULL DEFAULT 'series';
ALTER TABLE items ADD COLUMN poster TEXT NOT NULL DEFAULT '';
ALTER TABLE items ADD COLUMN description TEXT NOT NULL DEFAULT '';
