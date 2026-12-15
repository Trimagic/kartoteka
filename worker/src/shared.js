// Общий код Worker: карточки в D1 и скачивание страниц. Отдельный модуль, потому что
// именованные экспорты главного модуля Workers считает обработчиками.

export const STATUSES = new Set(['watching', 'planned', 'done', 'paused', 'dropped']);

export const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');

export function int(v, min, max) {
  const n = Number(v);
  if (v === null || v === undefined || v === '' || !Number.isFinite(n)) return null;
  return Math.min(max, Math.max(min, Math.round(n)));
}

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function clean(x) {
  if (!x || typeof x !== 'object') return null;
  const id = str(x.id, 64);
  const title = str(x.title, 200).trim();
  const updatedAt = int(x.updatedAt, 0, Number.MAX_SAFE_INTEGER);
  if (!id || !title || updatedAt === null) return null;
  return {
    id,
    title,
    kind: x.kind === 'movie' ? 'movie' : 'series',
    status: STATUSES.has(x.status) ? x.status : 'planned',
    rating: int(x.rating, 0, 10),
    season: int(x.season, 0, 10000) ?? 0,
    episode: int(x.episode, 0, 100000) ?? 0,
    year: int(x.year, 1800, 2200),
    tags: JSON.stringify(Array.isArray(x.tags) ? x.tags.slice(0, 30).map((t) => str(String(t), 50)) : []),
    url: str(x.url, 2000),
    links: JSON.stringify(Array.isArray(x.links)
      ? x.links.map((l) => str(String(l), 2000)).filter((l) => /^https?:\/\//i.test(l)).slice(0, 20) : []),
    notes: str(x.notes, 10000),
    poster: /^https?:\/\//i.test(str(x.poster, 2000)) ? str(x.poster, 2000) : '',
    description: str(x.description, 2000),
    createdAt: int(x.createdAt, 0, Number.MAX_SAFE_INTEGER) ?? updatedAt,
    updatedAt,
  };
}

export function rowToItem(r) {
  let tags = [];
  try { tags = JSON.parse(r.tags); } catch { /* пусто */ }
  let links = [];
  try { links = JSON.parse(r.links || '[]'); } catch { /* пусто */ }
  return {
    id: r.id,
    title: r.title,
    kind: r.kind,
    status: r.status,
    rating: r.rating,
    season: r.season,
    episode: r.episode,
    year: r.year,
    tags,
    url: r.url,
    links,
    notes: r.notes,
    poster: r.poster,
    description: r.description,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export const UPSERT = `
INSERT INTO items (user_id, id, title, status, rating, season, episode, year, tags, url, notes, created_at, updated_at, deleted, kind, poster, description, links)
VALUES (?16, ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, 0, ?13, ?14, ?15, ?17)
ON CONFLICT(user_id, id) DO UPDATE SET
  title = excluded.title, status = excluded.status, rating = excluded.rating,
  season = excluded.season, episode = excluded.episode, year = excluded.year,
  tags = excluded.tags, url = excluded.url, notes = excluded.notes,
  kind = excluded.kind, poster = excluded.poster, description = excluded.description, links = excluded.links,
  updated_at = excluded.updated_at, deleted = 0
WHERE excluded.updated_at >= items.updated_at`;

export async function listItems(env, userId) {
  const { results } = await env.DB
    .prepare('SELECT * FROM items WHERE user_id = ?1 AND deleted = 0 ORDER BY updated_at DESC')
    .bind(userId)
    .all();
  return results.map(rowToItem);
}

export const META_AGENTS = [
  'TelegramBot (like TwitterBot)',
  'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
];

export const META_MAX_BYTES = 1536 * 1024;

export function decodeHtml(buf, contentType) {
  let cs = (contentType.match(/charset=["']?([\w-]+)/i) || [])[1];
  if (!cs) {
    const head = new TextDecoder('latin1').decode(buf.slice(0, 4096));
    cs = (head.match(/<meta[^>]+charset=["']?([\w-]+)/i) || [])[1];
  }
  try { return new TextDecoder(cs || 'utf-8').decode(buf); } catch { return new TextDecoder('utf-8').decode(buf); }
}

export const hasMeta = (html) => /property=["']og:title|application\/ld\+json/i.test(html);

export async function fetchPage(target) {
  let url;
  try { url = new URL(target || ''); } catch { throw Object.assign(new Error('Некорректная ссылка'), { status: 400 }); }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') throw Object.assign(new Error('Нужна ссылка http(s)'), { status: 400 });

  let lastErr = 'не удалось открыть страницу';
  let fallback = null;
  for (const ua of META_AGENTS) {
    try {
      const res = await fetch(url.href, {
        redirect: 'follow',
        headers: {
          'User-Agent': ua,
          Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'ru-RU,ru;q=0.9,en;q=0.8',
        },
        signal: AbortSignal.timeout(10000),
      });
      if (!res.ok) { lastErr = `сайт ответил ${res.status}`; continue; }
      const type = res.headers.get('content-type') || '';
      if (type && !/html|xml/i.test(type)) { lastErr = 'по ссылке не веб-страница'; continue; }
      const buf = (await res.arrayBuffer()).slice(0, META_MAX_BYTES);
      const html = decodeHtml(buf, type);
      const result = { html, finalUrl: res.url || url.href };
      if (hasMeta(html)) return result;
      fallback = fallback || result; // страница открылась, но без метаданных — попробуем других ботов
    } catch (err) {
      lastErr = err.name === 'TimeoutError' ? 'сайт не ответил за 10 секунд' : 'не удалось открыть страницу';
    }
  }
  if (fallback) return fallback;
  throw new Error(lastErr);
}
