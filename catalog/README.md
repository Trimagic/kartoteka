# Каталог сериалов (веб-версия)

Каталог веб-версии лежит в `worker/site/catalog/shows.json` и собирается заранее
из TMDB. Сайт к TMDB не обращается и ключ не содержит.

## Как пересобрать

```bash
node catalog/fetch-shows.mjs
cd worker && npx wrangler deploy
```

Нужен токен TMDB: переменная окружения `TMDB_TOKEN` или файл `catalog/.env.local`
со строкой `TMDB_TOKEN=...` (файл в .gitignore). Подходит любой ключ —
«Ключ доступа к API» (Bearer) или короткий «Ключ API».

## Как добавить / изменить подборку

Правится один файл — `catalog/collections.config.json`. Каждая подборка — это
объект с `id`, `label` и `source`. Дальше просто `node catalog/fetch-shows.mjs`.

### Источники (`source`)

**`network`** — вся сеть/стриминг целиком:
```json
{ "id": "hbo", "label": "HBO", "source": "network", "networkId": 49, "pages": 5 }
```
`pages` — сколько страниц (по 20), либо `"allPages": true`.
Опционально `"originCountry": "KR"` — только из страны.
id сетей TMDB: Netflix 213, HBO 49, Apple TV+ 2552, Amazon 1024, Disney+ 2739, Hulu 453.

**`titles`** — просто список названий, id находятся автоматически:
```json
{
  "id": "my-pick", "label": "Моя подборка", "source": "titles",
  "preferCountry": "KR",
  "titles": [
    { "en": "Queen of Tears", "year": 2024 },
    { "en": "Trigger", "year": 2025, "id": 238084 }
  ]
}
```
- `en` — английское название для поиска, `year` помогает выбрать нужный.
- `preferCountry` (ISO, напр. `KR`) — предпочитать сериалы этой страны (убирает
  ложные совпадения для generic-названий вроде Karma/Shining).
- `id` — закрепить конкретный TMDB id вручную (когда авто-поиск ошибается или
  название слишком общее). Тогда поиск не выполняется.
- `ru` — необязательно, просто для читаемости и для отчёта о ненайденных.

**`company`** — вся студия-производитель (по `with_companies`):
```json
{ "id": "warner", "label": "Warner Bros.", "source": "company", "companyId": 1957, "allPages": true }
```
То же, что `network`, но по студии, а не каналу. Поддерживает `minRating`/`minVotes`.
`companyId` ищется через TMDB `/search/company` (напр. Warner Bros. Television = 1957).

**`idsFile`** — готовый список id из файла в `catalog/`:
```json
{ "id": "korea", "label": "Корея", "source": "idsFile", "file": "korea-ids.json" }
```
Файл — массив `[{ "id": 123, "ru": "..." }]` или просто `[123, 456]`.

**`ids`** — список id прямо в конфиге:
```json
{ "id": "mini", "label": "Мини", "source": "ids", "ids": [93405, 215720] }
```

## Что дотягивается по каждому сериалу

Название, год, жанры, страны, рейтинг + число голосов, описание, слоган, статус,
число сезонов/серий, постер и фоны, IMDb id, кадры, трейлеры (YouTube), актёры с фото.
Всё — одним запросом на сериал (`append_to_response`).
