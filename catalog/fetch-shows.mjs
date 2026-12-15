// Конвейер сбора каталога сериалов через TMDB -> worker/site/catalog/shows.json (веб-версия).
// Запуск: node catalog/fetch-shows.mjs, затем cd worker && npx wrangler deploy
//
// Что делает: читает catalog/collections.config.json, по каждой подборке
// получает список id (из сети / по названиям / из файла id / из списка id),
// затем ОДНИМ запросом на сериал дотягивает все детали (кадры, трейлеры,
// актёры, IMDb, оценки) и сохраняет готовый shows.json. Сайт читает только его.
//
// Токен берётся из TMDB_TOKEN или .env.local. Этот скрипт — инструмент
// разработки; в браузер/сайт он не попадает. Как добавлять подборки — см. catalog/README.md

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(fileURLToPath(import.meta.url))
const dataDir = root

function readToken() {
  if (process.env.TMDB_TOKEN) return process.env.TMDB_TOKEN.trim()
  try {
    const env = readFileSync(resolve(root, '.env.local'), 'utf8')
    const m = env.match(/^\s*(?:VITE_)?TMDB_TOKEN\s*=\s*(.+)\s*$/m)
    if (m) return m[1].trim()
  } catch {
    // нет файла
  }
  throw new Error('Не найден TMDB_TOKEN (.env.local или переменная окружения)')
}

const TOKEN = readToken()
const useBearer = TOKEN.includes('.') || TOKEN.length > 40
const BASE = 'https://api.themoviedb.org/3'
const IMG = 'https://image.tmdb.org/t/p'

async function api(path, params = {}, lang = 'ru-RU') {
  const url = new URL(BASE + path)
  url.searchParams.set('language', lang)
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
  const headers = { Accept: 'application/json' }
  if (useBearer) headers.Authorization = `Bearer ${TOKEN}`
  else url.searchParams.set('api_key', TOKEN)
  const res = await fetch(url, { headers })
  if (!res.ok) throw new Error(`TMDB ${res.status} — ${path}`)
  return res.json()
}

const img = (p, size) => (p ? `${IMG}/${size}${p}` : null)

async function mapPool(items, limit, fn) {
  const out = new Array(items.length)
  let i = 0
  const worker = async () => {
    while (i < items.length) {
      const idx = i++
      out[idx] = await fn(items[idx], idx)
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker))
  return out
}

// Жанры-исключения (напр. 16 мультфильм, 99 документальный)
const config = JSON.parse(readFileSync(resolve(dataDir, 'collections.config.json'), 'utf8'))
const excludeGenres = config.excludeGenres ?? []
const excludeSet = new Set(excludeGenres)

// ── Источники через discover (сеть / студия) ───────────────────
async function discoverIds(extra, c) {
  const base = { sort_by: 'popularity.desc', include_adult: 'false', ...extra }
  if (excludeGenres.length) base.without_genres = excludeGenres.join(',')
  if (c.minRating) base['vote_average.gte'] = String(c.minRating)
  if (c.minVotes) base['vote_count.gte'] = String(c.minVotes)
  const first = await api('/discover/tv', { ...base, page: '1' })
  const totalPages = c.allPages ? Math.min(first.total_pages, 500) : c.pages || 1
  const ids = []
  const take = (tv) => {
    if (!ids.includes(tv.id)) ids.push(tv.id)
  }
  first.results.forEach(take)
  for (let page = 2; page <= totalPages; page++) {
    const data = await api('/discover/tv', { ...base, page: String(page) })
    data.results.forEach(take)
  }
  return ids
}

function idsFromNetwork(c) {
  const extra = { with_networks: String(c.networkId) }
  if (c.originCountry) extra.with_origin_country = c.originCountry
  return discoverIds(extra, c)
}

function idsFromCompany(c) {
  // companyId (один) или companyIds (несколько, объединяются через OR)
  const companies = c.companyIds ? c.companyIds.join('|') : String(c.companyId)
  return discoverIds({ with_companies: companies }, c)
}

// ── Источник: список названий (авто-поиск id) ──────────────────
const stripSeq = (t) => t.replace(/\s+(Class\s+)?\d+$/i, '').trim()

async function search(q) {
  const data = await api('/search/tv', { query: q, include_adult: 'false' }, 'en-US')
  return data.results ?? []
}

function pickBest(results, year, preferCountry) {
  let pool = results
  if (preferCountry) {
    const f = results.filter(
      (r) => r.original_language === preferCountry.toLowerCase() || (r.origin_country ?? []).includes(preferCountry),
    )
    if (f.length) pool = f
  }
  if (!pool.length) return null
  return [...pool].sort((a, b) => {
    const ya = a.first_air_date ? Math.abs(Number(a.first_air_date.slice(0, 4)) - (year || 0)) : 99
    const yb = b.first_air_date ? Math.abs(Number(b.first_air_date.slice(0, 4)) - (year || 0)) : 99
    if (year && ya !== yb) return ya - yb
    return (b.popularity ?? 0) - (a.popularity ?? 0)
  })[0]
}

async function idsFromTitles(c) {
  const ids = []
  const unresolved = []
  for (const t of c.titles) {
    if (t.id) {
      ids.push(t.id) // закреплённый вручную id
      continue
    }
    const queries = [t.en]
    const base = stripSeq(t.en)
    if (base !== t.en) queries.push(base)
    let pick = null
    for (const q of queries) {
      pick = pickBest(await search(q), t.year, c.preferCountry)
      if (pick) break
    }
    if (pick) ids.push(pick.id)
    else unresolved.push(t.ru || t.en)
  }
  if (unresolved.length) console.log(`  не найдено (${unresolved.length}): ${unresolved.join(', ')}`)
  return [...new Set(ids)]
}

function idsFromFile(c) {
  const arr = JSON.parse(readFileSync(resolve(dataDir, c.file), 'utf8'))
  return arr.map((x) => (typeof x === 'number' ? x : x.id))
}

// ── Детали (обогащение) ────────────────────────────────────────
const STATUS_RU = {
  'Returning Series': 'Выходит',
  Ended: 'Завершён',
  Canceled: 'Закрыт',
  'In Production': 'В производстве',
  Planned: 'Анонсирован',
  Pilot: 'Пилот',
}

const WRITER_JOBS = new Set(['Writer', 'Screenplay', 'Teleplay', 'Story', 'Staff Writer', 'Head Writer'])

function toShow(d) {
  const trailers = (d.videos?.results ?? [])
    .filter((v) => v.site === 'YouTube' && (v.type === 'Trailer' || v.type === 'Teaser'))
    .slice(0, 3)
    .map((v) => ({ name: v.name, key: v.key, url: `https://www.youtube.com/watch?v=${v.key}` }))
  const images = (d.images?.backdrops ?? []).slice(0, 8).map((b) => img(b.file_path, 'w780')).filter(Boolean)
  // Состав по всем сезонам (aggregate_credits): у людей есть id — по нему веб-версия строит страницу человека
  const ag = d.aggregate_credits ?? {}
  const person = (p) => ({ id: p.id, name: p.name, photoUrl: img(p.profile_path, 'w185') })
  const cast = [...(ag.cast ?? [])]
    .sort((a, b) => (a.order ?? 999) - (b.order ?? 999))
    .slice(0, 15)
    .map((c) => ({
      ...person(c),
      character: [...(c.roles ?? [])].sort((a, b) => (b.episode_count ?? 0) - (a.episode_count ?? 0))[0]?.character || '',
      eps: c.total_episode_count || 0,
    }))
  // режиссёры и сценаристы — по числу серий, самые заметные
  const crewBy = (test, limit) => (ag.crew ?? [])
    .map((c) => ({ c, eps: (c.jobs ?? []).filter((j) => test(j.job)).reduce((n, j) => n + (j.episode_count || 0), 0) }))
    .filter((x) => x.eps > 0)
    .sort((a, b) => b.eps - a.eps)
    .slice(0, limit)
    .map(({ c, eps }) => ({ ...person(c), eps }))
  const directors = crewBy((j) => j === 'Director', 8)
  const writers = crewBy((j) => WRITER_JOBS.has(j), 8)
  const creators = (d.created_by ?? []).map(person)
  // годы выхода сезонов, начиная со 2-го (для пометки «новый сезон» в нужном году)
  const laterSeasons = (d.seasons ?? [])
    .filter((s) => s.season_number >= 2 && s.air_date)
    .map((s) => ({ n: s.season_number, year: Number(s.air_date.slice(0, 4)) }))
  return {
    id: d.id,
    title: d.name,
    originalLanguage: d.original_language || '',
    year: d.first_air_date ? d.first_air_date.slice(0, 4) : '',
    firstAirDate: d.first_air_date || '',
    lastAirDate: d.last_air_date || '',
    genreIds: (d.genres ?? []).map((g) => g.id),
    genres: (d.genres ?? []).map((g) => g.name).slice(0, 3).join(', ') || '—',
    countries: d.origin_country ?? [],
    rating: Math.round((d.vote_average ?? 0) * 10) / 10,
    voteCount: d.vote_count ?? 0,
    popularity: d.popularity ?? 0,
    overview: d.overview ?? '',
    tagline: d.tagline ?? '',
    status: STATUS_RU[d.status] ?? d.status ?? '',
    seasons: d.number_of_seasons ?? 0,
    episodes: d.number_of_episodes ?? 0,
    posterUrl: img(d.poster_path, 'w500'),
    backdropUrl: img(d.backdrop_path, 'w1280'),
    imdbId: d.external_ids?.imdb_id ?? null,
    images,
    trailers,
    cast,
    creators,
    directors,
    writers,
    laterSeasons,
  }
}

// ── Основной конвейер ──────────────────────────────────────────
const collectionIds = {}
for (const c of config.collections) {
  let ids
  if (c.source === 'network') ids = await idsFromNetwork(c)
  else if (c.source === 'company') ids = await idsFromCompany(c)
  else if (c.source === 'titles') ids = await idsFromTitles(c)
  else if (c.source === 'idsFile') ids = idsFromFile(c)
  else if (c.source === 'ids') ids = c.ids
  else throw new Error(`Неизвестный source: ${c.source} (подборка ${c.id})`)
  collectionIds[c.id] = ids
  console.log(`${c.label}: ${ids.length} сериалов`)
}

const allIds = [...new Set(Object.values(collectionIds).flat())]
console.log(`Детали для ${allIds.length} сериалов…`)
const details = await mapPool(allIds, 12, (id) =>
  api(`/tv/${id}`, {
    append_to_response: 'images,videos,aggregate_credits,external_ids',
    include_image_language: 'ru,en,null',
    include_video_language: 'ru,en',
  }).catch(() => null),
)
const byId = new Map()
for (const d of details) if (d && d.id) byId.set(d.id, toShow(d))

const genres = (await api('/genre/tv/list')).genres

// id, что уже есть в платформенных подборках (всё, кроме студий-company)
const platformIds = new Set()
for (const c of config.collections) {
  if (c.source !== 'company') for (const id of collectionIds[c.id]) platformIds.add(id)
}

const out = { generatedAt: new Date().toISOString().slice(0, 10), genres, collections: {} }
for (const c of config.collections) {
  let ids = collectionIds[c.id]
  // студийные подборки не дублируют то, что уже есть в платформенных
  if (c.source === 'company') ids = ids.filter((id) => !platformIds.has(id))
  const shows = ids
    .map((id) => byId.get(id))
    .filter(Boolean)
    .filter((s) => !s.genreIds.some((g) => excludeSet.has(g)))
    // без жанров в TMDB = обычно спецвыпуски/афтершоу/реалити-компаньоны — убираем
    .filter((s) => s.genreIds.length > 0)
    // иноязычные без перевода (нет кириллицы И язык оригинала не английский) = нишевое — убираем;
    // англоязычные оставляем, даже если русского названия нет (1883, Halo и т.п.)
    .filter((s) => /[Ѐ-ӿ]/.test(s.title) || s.originalLanguage === 'en')
  out.collections[c.id] = { label: c.label, shows }
  console.log(`  ${c.label}: ${shows.length}${c.source === 'company' ? ' (без пересечений с платформами)' : ''}`)
}

// Данные кладём в статику Worker — веб-версия подгружает их при открытии каталога.
const publicDir = resolve(root, '../worker/site/catalog')
mkdirSync(publicDir, { recursive: true })
writeFileSync(resolve(publicDir, 'shows.json'), JSON.stringify(out), 'utf8')
console.log('Сохранено -> worker/site/catalog/shows.json')
