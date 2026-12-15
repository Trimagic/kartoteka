-- Бот: разобранная ссылка ждёт решения пользователя («добавить ссылку к похожей» или «добавить отдельно»)
CREATE TABLE IF NOT EXISTS bot_pending (
  key         TEXT PRIMARY KEY,
  user_id     TEXT NOT NULL,
  data        TEXT NOT NULL,
  created_at  INTEGER NOT NULL
);
