# Картотека сериалов

Расширение для Chrome/Edge: личная картотека сериалов и фильмов — статус, сезон и серия, оценка, заметки, постеры.
Карточки можно создавать по ссылкам (название, постер, год, жанры и описание подтягиваются со страницы),
а вход через Telegram даёт общую картотеку на всех компьютерах.

## Установка расширения

1. Откройте `chrome://extensions` и включите «Режим разработчика».
2. «Загрузить распакованное расширение» → выберите папку репозитория (где лежит `manifest.json`).

## Сервер (Cloudflare Worker + D1)

Папка `worker/` — API поверх Cloudflare D1 (SQLite): синхронизация карточек, вход через Telegram, загрузка страниц для парсера.

```bash
cd worker
npx wrangler d1 create kartoteka            # один раз; id базы — в wrangler.toml
npx wrangler d1 execute kartoteka --remote --file schema.sql
npx wrangler secret put TELEGRAM_BOT_TOKEN   # токен бота от @BotFather
npx wrangler secret put API_TOKEN            # необязательно: ключ владельца для входа без Telegram
npx wrangler deploy
```

Для входа через Telegram боту нужно привязать домен Worker’а: в @BotFather → `/setdomain`.

Миграции для уже существующей базы лежат в `worker/migrations/`.
