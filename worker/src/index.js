import { appPage } from './app.js';

// API картотеки поверх Cloudflare D1. У каждого пользователя своя картотека.
//
// Вход:
//   GET  /auth/telegram?ext=<id>     — начать вход через Telegram (во вкладке браузера)
//   GET  /auth/telegram/done         — сюда Telegram возвращает пользователя (данные во фрагменте #tgAuthResult)
//   GET  /auth/telegram/finish       — проверка подписи, создание сессии, возврат на chrome-extension://<id>/auth.html
//   POST /auth/logout                — завершить сессию
//   GET  /me                         — кто я
//   POST /me/public                  — { public: true|false } — показывать ли свою картотеку в «Подборках»
//   POST /auth/webapp                — { initData } — вход из Telegram Mini App → { token, user }
//
// Подборки (без входа):
//   GET  /people                     — открытые картотеки других людей
//   GET  /people/<publicId>          — карточки одной открытой картотеки (без личных заметок)
//
// Telegram Mini App:
//   GET  /app                        — само приложение (кнопка «Картотека» в меню бота)
//   POST /admin/setup-bot            — (ключ API_TOKEN) поставить кнопку меню бота на /app
//
// Данные (нужен заголовок Authorization: Bearer <токен сессии или API_TOKEN>):
//   GET  /items                      — все записи пользователя (без удалённых)
//   POST /sync                       — { upserts: [item], deletes: [{ id, updatedAt }] } → { items }
//   GET  /meta?url=…                 — скачивает страницу для парсера (как бот превью ссылок)
//
// Секреты (npx wrangler secret put …):
//   TELEGRAM_BOT_TOKEN — токен бота от @BotFather (у бота должен быть /setdomain на адрес этого Worker)
//   API_TOKEN          — необязательный ключ владельца (вход без Telegram, записи с user_id = '')

const STATUSES = new Set(['watching', 'planned', 'done', 'paused', 'dropped']);
const MAX_BODY = 2 * 1024 * 1024; // 2 МБ
const CHUNK = 50; // столько запросов в одном batch к D1
const SESSION_TTL = 180 * 24 * 3600 * 1000; // сессия живёт 180 дней с последнего использования
const TG_AUTH_MAX_AGE = 24 * 3600; // данные входа Telegram действительны сутки
// После входа возвращаем пользователя на страницу расширения chrome-extension://<id>/auth.html.
// ID расширения Chrome/Edge — 32 буквы a–p.
const EXT_ID_RE = /^[a-p]{32}$/;
const extAuthUrl = (ext) => `chrome-extension://${ext}/auth.html`;

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type',
  'Access-Control-Max-Age': '86400',
};

function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8' },
  });
}

const enc = new TextEncoder();
const toHex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const sha256 = async (data) => crypto.subtle.digest('SHA-256', typeof data === 'string' ? enc.encode(data) : data);

function safeEqual(a, b) {
  const x = enc.encode(a);
  const y = enc.encode(b);
  if (x.byteLength !== y.byteLength) {
    crypto.subtle.timingSafeEqual(x, x); // одинаковое время ответа
    return false;
  }
  return crypto.subtle.timingSafeEqual(x, y);
}

const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
function int(v, min, max) {
  const n = Number(v);
  if (v === null || v === undefined || v === '' || !Number.isFinite(n)) return null;
  return Math.min(max, Math.max(min, Math.round(n)));
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/* ---------- Пользователи и сессии ---------- */

function publicUser(u) {
  if (!u) return null;
  const name = [u.first_name, u.last_name].filter(Boolean).join(' ') || (u.username ? '@' + u.username : 'Пользователь');
  return { id: u.id, name, username: u.username || '', photo: u.photo_url || '' };
}

// Кто делает запрос: по токену сессии (вход через Telegram) или по ключу владельца API_TOKEN
async function getUser(req, env) {
  const auth = req.headers.get('Authorization') || '';
  const m = auth.match(/^Bearer\s+(\S{16,200})$/);
  if (!m) return null;
  const token = m[1];

  if (env.API_TOKEN && safeEqual(token, env.API_TOKEN)) {
    return { id: '', name: 'Владелец (вход по ключу)', username: '', photo: '' };
  }

  const hash = toHex(await sha256(token));
  const row = await env.DB.prepare(
    `SELECT s.last_used, u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?1`,
  ).bind(hash).first();
  if (!row) return null;

  const now = Date.now();
  if (now - row.last_used > SESSION_TTL) {
    await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?1').bind(hash).run();
    return null;
  }
  if (now - row.last_used > 3600 * 1000) {
    await env.DB.prepare('UPDATE sessions SET last_used = ?2 WHERE token_hash = ?1').bind(hash, now).run();
  }
  return { ...publicUser(row), public: !!row.is_public, publicId: row.public_id || '', tokenHash: hash };
}

/* ---------- Вход через Telegram ---------- */

function page(title, body, script = '') {
  return new Response(`<!DOCTYPE html><html lang="ru"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(title)}</title>
<style>
  body{margin:0;min-height:100vh;display:grid;place-items:center;font:15px/1.5 system-ui,Segoe UI,sans-serif;color:#f5f4ff;
    background:radial-gradient(90% 60% at 0 0,rgba(76,29,149,.45),transparent 60%),#08080a}
  .box{max-width:360px;padding:28px;border-radius:16px;text-align:center;background:rgba(255,255,255,.045);
    border:1px solid rgba(255,255,255,.09);backdrop-filter:blur(16px);box-shadow:0 8px 24px rgba(0,0,0,.45)}
  h1{font-size:19px;margin:0 0 8px} p{color:rgba(232,230,255,.7);margin:0 0 6px}
  .spin{width:28px;height:28px;margin:6px auto 14px;border-radius:50%;border:3px solid rgba(255,255,255,.2);border-top-color:#a78bfa;animation:s .8s linear infinite}
  @keyframes s{to{transform:rotate(360deg)}}
</style></head><body><div class="box">${body}</div>${script ? `<script>${script}</script>` : ''}</body></html>`, {
    headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Referrer-Policy': 'no-referrer' },
  });
}

const errorPage = (text) => page('Вход не удался', `<h1>Не получилось войти</h1><p>${escapeHtml(text)}</p>`);

// Имя бота нужно официальной кнопке Telegram — узнаём его один раз через getMe
let botUsername = '';
async function getBotUsername(env) {
  if (botUsername) return botUsername;
  const r = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/getMe`);
  const d = await r.json();
  if (!d.ok) throw new Error(d.description || 'getMe failed');
  botUsername = d.result.username;
  return botUsername;
}

// Вход идёт в обычной вкладке браузера со страницей сервера и официальной кнопкой Telegram.
// Кнопка сама открывает окно oauth.telegram.org и получает результат обратно (postMessage),
// а прямой переход на oauth.telegram.org без «родителя» после подтверждения просто закрывает окно.
async function authStart(url, env) {
  const ext = url.searchParams.get('ext') || '';
  if (!EXT_ID_RE.test(ext)) return errorPage('Вход можно начать только из расширения «Картотека».');
  if (!env.TELEGRAM_BOT_TOKEN) return errorPage('Вход через Telegram ещё не настроен: на сервере нет TELEGRAM_BOT_TOKEN.');
  let bot;
  try { bot = await getBotUsername(env); } catch { return errorPage('Telegram сейчас недоступен, попробуйте позже.'); }

  return page('Вход через Telegram', `
    <div style="font-size:34px;margin-bottom:6px">🎬</div>
    <h1>Вход в «Картотеку»</h1>
    <p>Нажмите кнопку и подтвердите вход в Telegram.</p>
    <div style="min-height:48px;margin:16px 0 6px"><script async src="https://telegram.org/js/telegram-widget.js?22"
      data-telegram-login="${escapeHtml(bot)}" data-size="large" data-radius="12"
      data-request-access="write" data-userpic="true" data-lang="ru" data-onauth="onTg(user)"></script></div>
    <p id="st" style="font-size:13px"></p>`, `
    var ext = ${JSON.stringify(ext)};
    function onTg(user) {
      document.getElementById('st').textContent = 'Проверяю…';
      var d = btoa(unescape(encodeURIComponent(JSON.stringify(user))));
      location.replace('/auth/telegram/finish?ext=' + ext + '&d=' + encodeURIComponent(d));
    }`);
}

// Telegram кладёт результат во фрагмент (#tgAuthResult=…), его видит только браузер — передаём на сервер
function authDone(url) {
  const ext = url.searchParams.get('ext') || '';
  if (!EXT_ID_RE.test(ext)) return errorPage('Неверный адрес возврата.');
  return page('Вход…', '<div class="spin"></div><h1>Входим…</h1><p>Проверяю данные Telegram</p>', `
    var m = location.hash.match(/tgAuthResult=([^&]+)/);
    var ext = ${JSON.stringify(ext)};
    if (m) location.replace('/auth/telegram/finish?ext=' + ext + '&d=' + encodeURIComponent(m[1]));
    else location.replace(${JSON.stringify(extAuthUrl(ext))} + '#error=' + encodeURIComponent('Вход отменён'));
  `);
}

function decodeTgResult(d) {
  let b64 = d.replace(/-/g, '+').replace(/_/g, '/');
  while (b64.length % 4) b64 += '=';
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}

// Проверка подписи по правилам Telegram: HMAC-SHA256(data_check_string, SHA256(bot_token))
async function verifyTelegram(data, botToken) {
  if (!data || typeof data !== 'object' || typeof data.hash !== 'string') return false;
  const check = Object.keys(data)
    .filter((k) => k !== 'hash' && data[k] !== undefined && data[k] !== null)
    .sort()
    .map((k) => `${k}=${data[k]}`)
    .join('\n');
  const key = await crypto.subtle.importKey('raw', await sha256(botToken), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = toHex(await crypto.subtle.sign('HMAC', key, enc.encode(check)));
  if (!safeEqual(sig, data.hash.toLowerCase())) return false;
  const age = Math.floor(Date.now() / 1000) - Number(data.auth_date);
  return Number.isFinite(age) && age >= -300 && age <= TG_AUTH_MAX_AGE;
}

async function authFinish(url, env) {
  const ext = url.searchParams.get('ext') || '';
  if (!EXT_ID_RE.test(ext)) return errorPage('Неверный адрес возврата.');
  // Переход на chrome-extension:// делаем скриптом: серверный 302 на такую схему браузер не пропустит
  const back = (hash, ok = false) => page(ok ? 'Вход выполнен' : 'Вход не удался',
    ok ? '<div class="spin"></div><h1>Готово!</h1><p>Возвращаемся в расширение…</p>'
      : '<h1>Не получилось войти</h1><p>Возвращаемся в расширение…</p>',
    `location.replace(${JSON.stringify(extAuthUrl(ext))} + '#' + ${JSON.stringify(hash)} + '&api=' + encodeURIComponent(location.origin));`);
  if (!env.TELEGRAM_BOT_TOKEN) return back('error=' + encodeURIComponent('Вход через Telegram не настроен на сервере'));

  let data;
  try { data = decodeTgResult(url.searchParams.get('d') || ''); } catch { return back('error=' + encodeURIComponent('Повреждённый ответ Telegram')); }
  if (!(await verifyTelegram(data, env.TELEGRAM_BOT_TOKEN))) {
    return back('error=' + encodeURIComponent('Telegram не подтвердил вход — попробуйте ещё раз'));
  }

  const token = await loginUser(env, data);
  return back('token=' + token, true);
}

// Сохраняем пользователя Telegram и выдаём новую сессию (токен знает только клиент)
async function loginUser(env, data) {
  const now = Date.now();
  const id = String(data.id);
  const photo = /^https:\/\//.test(data.photo_url || '') ? data.photo_url : '';
  await env.DB.prepare(`
    INSERT INTO users (id, first_name, last_name, username, photo_url, created_at, last_login)
    VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)
    ON CONFLICT(id) DO UPDATE SET first_name = excluded.first_name, last_name = excluded.last_name,
      username = excluded.username, photo_url = COALESCE(NULLIF(excluded.photo_url, ''), users.photo_url),
      last_login = excluded.last_login`,
  ).bind(id, str(data.first_name, 100), str(data.last_name, 100), str(data.username, 64), str(photo, 500), now).run();

  const token = toHex(crypto.getRandomValues(new Uint8Array(32)));
  await env.DB.prepare('INSERT INTO sessions (token_hash, user_id, created_at, last_used) VALUES (?1, ?2, ?3, ?3)')
    .bind(toHex(await sha256(token)), id, now).run();
  return token;
}

/* ---------- Telegram Mini App ---------- */

// Подпись initData Mini App: secret = HMAC_SHA256("WebAppData", bot_token), hash = HMAC_SHA256(secret, data_check_string)
async function verifyWebApp(initData, botToken) {
  const params = new URLSearchParams(initData);
  const hash = params.get('hash') || '';
  params.delete('hash');
  const check = [...params.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([k, v]) => `${k}=${v}`).join('\n');
  const hmac = async (key, msg) => {
    const k = await crypto.subtle.importKey('raw', typeof key === 'string' ? enc.encode(key) : key, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
    return crypto.subtle.sign('HMAC', k, enc.encode(msg));
  };
  const secret = await hmac('WebAppData', botToken);
  const sig = toHex(await hmac(secret, check));
  if (!hash || !safeEqual(sig, hash.toLowerCase())) return null;
  const age = Math.floor(Date.now() / 1000) - Number(params.get('auth_date'));
  if (!Number.isFinite(age) || age < -300 || age > TG_AUTH_MAX_AGE) return null;
  try { return JSON.parse(params.get('user') || 'null'); } catch { return null; }
}

async function authWebApp(req, env) {
  if (!env.TELEGRAM_BOT_TOKEN) return json({ error: 'Вход через Telegram не настроен' }, 503);
  let body;
  try { body = await req.json(); } catch { return json({ error: 'Некорректный JSON' }, 400); }
  const initData = str(body?.initData, 8192);
  const u = initData && await verifyWebApp(initData, env.TELEGRAM_BOT_TOKEN);
  if (!u || !u.id) return json({ error: 'Telegram не подтвердил вход' }, 401);
  const token = await loginUser(env, u);
  const row = await env.DB.prepare('SELECT * FROM users WHERE id = ?1').bind(String(u.id)).first();
  return json({ token, user: { ...publicUser(row), public: !!row.is_public, publicId: row.public_id || '' } });
}

async function setupBot(url, env) {
  if (!env.TELEGRAM_BOT_TOKEN) return json({ error: 'Нет TELEGRAM_BOT_TOKEN' }, 503);
  const call = async (method, payload) => (await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
  })).json();
  const appUrl = url.origin + '/app';
  const menu = await call('setChatMenuButton', { menu_button: { type: 'web_app', text: 'Картотека', web_app: { url: appUrl } } });
  const desc = await call('setMyShortDescription', { short_description: 'Картотека сериалов и фильмов: своя и чужие подборки', language_code: 'ru' });
  return json({ appUrl, menu, desc });
}

/* ---------- Подборки ---------- */

const PUBLIC_ID_RE = /^[a-z0-9]{6,24}$/;

async function setPublic(req, env, user) {
  if (!user.id) return json({ error: 'Подборки доступны только при входе через Telegram' }, 400);
  let body;
  try { body = await req.json(); } catch { return json({ error: 'Некорректный JSON' }, 400); }
  const on = !!body?.public;
  let pid = user.publicId;
  if (on && !pid) pid = toHex(crypto.getRandomValues(new Uint8Array(6)));
  await env.DB.prepare('UPDATE users SET is_public = ?2, public_id = ?3 WHERE id = ?1').bind(user.id, on ? 1 : 0, pid || null).run();
  return json({ public: on, publicId: pid || '' });
}

const pubPerson = (r) => {
  const name = [r.first_name, r.last_name].filter(Boolean).join(' ') || 'Без имени';
  return { id: r.public_id, name, photo: r.photo_url || '' };
};

async function listPeople(env) {
  const { results } = await env.DB.prepare(`
    SELECT u.public_id, u.first_name, u.last_name, u.photo_url,
      COUNT(*) AS total,
      SUM(i.status = 'watching') AS watching,
      SUM(i.status = 'done') AS done,
      SUM(i.kind = 'movie') AS movies,
      MAX(i.updated_at) AS updated
    FROM users u JOIN items i ON i.user_id = u.id AND i.deleted = 0
    WHERE u.is_public = 1 AND u.public_id IS NOT NULL
    GROUP BY u.id ORDER BY updated DESC LIMIT 200`).all();
  const { results: posters } = await env.DB.prepare(`
    SELECT public_id, poster FROM (
      SELECT u.public_id, i.poster, ROW_NUMBER() OVER (PARTITION BY i.user_id ORDER BY i.updated_at DESC) AS rn
      FROM items i JOIN users u ON u.id = i.user_id
      WHERE u.is_public = 1 AND i.deleted = 0 AND i.poster != ''
    ) WHERE rn <= 4`).all();
  const byUser = {};
  for (const p of posters) (byUser[p.public_id] ||= []).push(p.poster);
  return json({
    people: results.map((r) => ({
      ...pubPerson(r),
      total: r.total, watching: r.watching || 0, done: r.done || 0, movies: r.movies || 0,
      updated: r.updated, posters: byUser[r.public_id] || [],
    })),
  });
}

async function personItems(env, pid) {
  if (!PUBLIC_ID_RE.test(pid)) return json({ error: 'Не найдено' }, 404);
  const u = await env.DB.prepare('SELECT * FROM users WHERE public_id = ?1 AND is_public = 1').bind(pid).first();
  if (!u) return json({ error: 'Эта картотека закрыта или не существует' }, 404);
  const items = (await listItems(env, u.id)).map(({ notes, ...it }) => it); // личные заметки не показываем
  return json({ person: pubPerson(u), items });
}

/* ---------- Карточки ---------- */

function clean(x) {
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

function rowToItem(r) {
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

// Побеждает более свежая правка (по updatedAt). Чужие записи недоступны: ключ — (user_id, id).
const UPSERT = `
INSERT INTO items (user_id, id, title, status, rating, season, episode, year, tags, url, notes, created_at, updated_at, deleted, kind, poster, description, links)
VALUES (?16, ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, 0, ?13, ?14, ?15, ?17)
ON CONFLICT(user_id, id) DO UPDATE SET
  title = excluded.title, status = excluded.status, rating = excluded.rating,
  season = excluded.season, episode = excluded.episode, year = excluded.year,
  tags = excluded.tags, url = excluded.url, notes = excluded.notes,
  kind = excluded.kind, poster = excluded.poster, description = excluded.description, links = excluded.links,
  updated_at = excluded.updated_at, deleted = 0
WHERE excluded.updated_at >= items.updated_at`;

const DELETE = `
INSERT INTO items (user_id, id, title, created_at, updated_at, deleted)
VALUES (?3, ?1, '', ?2, ?2, 1)
ON CONFLICT(user_id, id) DO UPDATE SET deleted = 1, updated_at = excluded.updated_at
WHERE excluded.updated_at >= items.updated_at`;

async function listItems(env, userId) {
  const { results } = await env.DB
    .prepare('SELECT * FROM items WHERE user_id = ?1 AND deleted = 0 ORDER BY updated_at DESC')
    .bind(userId)
    .all();
  return results.map(rowToItem);
}

async function sync(req, env, userId) {
  const text = await req.text();
  if (text.length > MAX_BODY) return json({ error: 'Слишком большой запрос' }, 413);
  let body;
  try { body = JSON.parse(text); } catch { return json({ error: 'Некорректный JSON' }, 400); }

  const stmts = [];
  for (const raw of Array.isArray(body.upserts) ? body.upserts : []) {
    const it = clean(raw);
    if (!it) continue;
    stmts.push(env.DB.prepare(UPSERT).bind(
      it.id, it.title, it.status, it.rating, it.season, it.episode, it.year,
      it.tags, it.url, it.notes, it.createdAt, it.updatedAt,
      it.kind, it.poster, it.description, userId, it.links,
    ));
  }
  for (const d of Array.isArray(body.deletes) ? body.deletes : []) {
    const id = str(d?.id, 64);
    const ts = int(d?.updatedAt, 0, Number.MAX_SAFE_INTEGER);
    if (id && ts !== null) stmts.push(env.DB.prepare(DELETE).bind(id, ts, userId));
  }
  for (let i = 0; i < stmts.length; i += CHUNK) {
    await env.DB.batch(stmts.slice(i, i + CHUNK));
  }
  return json({ items: await listItems(env, userId) });
}

/* ---------- /meta: скачать страницу для парсера ---------- */

// Многие сайты не пускают обычные запросы (403, капча), но отдают заголовок и картинку
// ботам, которые строят превью ссылок (Telegram, Facebook). Пробуем по очереди.
const META_AGENTS = [
  'TelegramBot (like TwitterBot)',
  'facebookexternalhit/1.1 (+http://www.facebook.com/externalhit_uatext.php)',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
];
const META_MAX_BYTES = 1536 * 1024;

function decodeHtml(buf, contentType) {
  let cs = (contentType.match(/charset=["']?([\w-]+)/i) || [])[1];
  if (!cs) {
    const head = new TextDecoder('latin1').decode(buf.slice(0, 4096));
    cs = (head.match(/<meta[^>]+charset=["']?([\w-]+)/i) || [])[1];
  }
  try { return new TextDecoder(cs || 'utf-8').decode(buf); } catch { return new TextDecoder('utf-8').decode(buf); }
}

// Есть ли в странице то, ради чего мы её качали
const hasMeta = (html) => /property=["']og:title|application\/ld\+json/i.test(html);

async function meta(target) {
  let url;
  try { url = new URL(target || ''); } catch { return json({ error: 'Некорректная ссылка' }, 400); }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return json({ error: 'Нужна ссылка http(s)' }, 400);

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
      if (hasMeta(html)) return json(result);
      fallback = fallback || result; // страница открылась, но без метаданных — попробуем других ботов
    } catch (err) {
      lastErr = err.name === 'TimeoutError' ? 'сайт не ответил за 10 секунд' : 'не удалось открыть страницу';
    }
  }
  return fallback ? json(fallback) : json({ error: lastErr }, 502);
}

/* ---------- Маршруты ---------- */

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const { pathname } = url;

    try {
      // Страницы входа открываются в окне браузера — без заголовка Authorization
      if (req.method === 'GET' && pathname === '/auth/telegram') return await authStart(url, env);
      if (req.method === 'GET' && pathname === '/auth/telegram/done') return authDone(url);
      if (req.method === 'GET' && pathname === '/auth/telegram/finish') return await authFinish(url, env);

      if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: CORS });
      if (req.method === 'GET' && pathname === '/config') {
        let bot = '';
        try { if (env.TELEGRAM_BOT_TOKEN) bot = await getBotUsername(env); } catch { /* Telegram недоступен */ }
        return json({ telegram: !!env.TELEGRAM_BOT_TOKEN, bot });
      }
      if (req.method === 'GET' && (pathname === '/app' || pathname === '/app/')) {
        let bot = '';
        try { if (env.TELEGRAM_BOT_TOKEN) bot = await getBotUsername(env); } catch { /* без имени бота */ }
        return new Response(appPage(bot), {
          headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache', 'Referrer-Policy': 'no-referrer' },
        });
      }
      if (req.method === 'POST' && pathname === '/auth/webapp') return await authWebApp(req, env);
      if (req.method === 'GET' && pathname === '/people') return await listPeople(env);
      if (req.method === 'GET' && pathname.startsWith('/people/')) return await personItems(env, pathname.slice(8));

      const user = await getUser(req, env);
      if (!user) return json({ error: 'Нужно войти заново' }, 401);

      if (req.method === 'GET' && pathname === '/me') {
        const { tokenHash, ...pub } = user;
        return json({ user: pub });
      }
      if (req.method === 'POST' && pathname === '/me/public') return await setPublic(req, env, user);
      if (req.method === 'POST' && pathname === '/admin/setup-bot') {
        if (user.id !== '') return json({ error: 'Только для владельца' }, 403);
        return await setupBot(url, env);
      }
      if (req.method === 'POST' && pathname === '/auth/logout') {
        if (user.tokenHash) await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?1').bind(user.tokenHash).run();
        return json({ ok: true });
      }
      if (req.method === 'GET' && pathname === '/meta') return await meta(url.searchParams.get('url'));
      if (req.method === 'GET' && pathname === '/items') return json({ items: await listItems(env, user.id) });
      if (req.method === 'POST' && pathname === '/sync') return await sync(req, env, user.id);
      return json({ error: 'Не найдено' }, 404);
    } catch (err) {
      return json({ error: 'Ошибка сервера: ' + err.message }, 500);
    }
  },
};
