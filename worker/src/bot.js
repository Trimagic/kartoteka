// Бот: присылаете ссылку на сериал или фильм — он разбирает страницу и кладёт карточку в вашу картотеку.
// Кнопки под ответом: сменить статус, открыть Mini App. Если похожая карточка уже есть — спросит,
// добавить ссылку к ней или завести отдельную.
import { clean, rowToItem, UPSERT, listItems, escapeHtml, fetchPage } from './shared.js';
import { parse, looksBlocked, extractUrls } from './parse.js';

const STATUS = { watching: 'Смотрю', planned: 'Буду смотреть', done: 'Просмотрено', paused: 'На паузе', dropped: 'Брошено' };
// Коротко для callback_data (у Telegram предел 64 байта)
const ST_CODE = { watching: 'w', planned: 'p', done: 'd', paused: 'a', dropped: 'x' };
const CODE_ST = Object.fromEntries(Object.entries(ST_CODE).map(([k, v]) => [v, k]));
const MAX_LINKS = 5;
const PENDING_TTL = 24 * 3600 * 1000;

const enc = new TextEncoder();
const toHex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');

// Секрет вебхука выводим из токена бота — отдельный секрет хранить не нужно
export async function webhookSecret(env) {
  const h = await crypto.subtle.digest('SHA-256', enc.encode('kartoteka-webhook:' + env.TELEGRAM_BOT_TOKEN));
  return toHex(h).slice(0, 48);
}

function tg(env, method, payload) {
  return fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/${method}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload),
  }).then((r) => r.json()).catch(() => ({ ok: false }));
}

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const randKey = () => toHex(crypto.getRandomValues(new Uint8Array(6)));
const pad = (n) => String(n ?? 0).padStart(2, '0');

function normTitle(t) {
  return String(t || '').toLowerCase().replace(/ё/g, 'е')
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}
function normUrl(u) {
  try {
    const x = new URL(u);
    return (x.hostname.replace(/^www\./, '') + x.pathname.replace(/\/+$/, '')).toLowerCase();
  } catch { return ''; }
}
function titlesMatch(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  const [s, l] = a.length < b.length ? [a, b] : [b, a];
  return s.length >= 3 && l.includes(s);
}
const allLinks = (it) => [it.url, ...(it.links || [])].filter(Boolean);

function findMatch(items, data) {
  const u = normUrl(data.url);
  const byUrl = u && items.find((it) => allLinks(it).some((l) => normUrl(l) === u));
  if (byUrl) return { item: byUrl, by: 'url' };
  const t = normTitle(data.title);
  const byTitle = items.find((it) => normTitle(it.title) === t) || items.find((it) => titlesMatch(normTitle(it.title), t));
  return byTitle ? { item: byTitle, by: 'title' } : null;
}

// Пользователь бота — тот же, что входит в расширение через Telegram (id = Telegram ID)
async function ensureUser(env, from) {
  const now = Date.now();
  await env.DB.prepare(`
    INSERT INTO users (id, first_name, last_name, username, photo_url, created_at, last_login)
    VALUES (?1, ?2, ?3, ?4, '', ?5, ?5)
    ON CONFLICT(id) DO UPDATE SET first_name = excluded.first_name, last_name = excluded.last_name, username = excluded.username`,
  ).bind(String(from.id), String(from.first_name || '').slice(0, 100), String(from.last_name || '').slice(0, 100),
    String(from.username || '').slice(0, 64), now).run();
  return String(from.id);
}

async function saveItem(env, userId, item) {
  const it = clean(item);
  if (!it) throw new Error('не получилось сохранить карточку');
  await env.DB.prepare(UPSERT).bind(
    it.id, it.title, it.status, it.rating, it.season, it.episode, it.year,
    it.tags, it.url, it.notes, it.createdAt, it.updatedAt,
    it.kind, it.poster, it.description, userId, it.links,
  ).run();
  return it;
}

async function getItem(env, userId, id) {
  const r = await env.DB.prepare('SELECT * FROM items WHERE user_id = ?1 AND id = ?2 AND deleted = 0').bind(userId, id).first();
  return r ? rowToItem(r) : null;
}

/* ---------- Ответы ---------- */

function statusKeyboard(origin, it) {
  const btn = (k) => ({ text: (it.status === k ? '✅ ' : '') + STATUS[k], callback_data: `s:${ST_CODE[k]}:${it.id}` });
  return {
    inline_keyboard: [
      [btn('watching'), btn('planned')],
      [btn('done'), btn('paused'), btn('dropped')],
      [{ text: 'Открыть картотеку', web_app: { url: origin + '/app' } }],
    ],
  };
}

function cardText(it, head) {
  const kind = it.kind === 'movie' ? 'Фильм' : 'Сериал';
  const lines = [
    head ? `<b>${escapeHtml(head)}</b>` : null,
    `<b>${escapeHtml(it.title)}</b>`,
    `${kind}${it.year ? ' · ' + it.year : ''}${it.kind !== 'movie' && it.season ? ` · S${pad(it.season)}E${pad(it.episode)}` : ''}`,
    it.tags?.length ? escapeHtml(it.tags.slice(0, 5).join(', ')) : null,
    it.description ? `\n${escapeHtml(it.description.slice(0, 350))}${it.description.length > 350 ? '…' : ''}` : null,
    `\nСтатус: <b>${STATUS[it.status] || it.status}</b> — сменить кнопками ниже`,
  ];
  return lines.filter((x) => x !== null).join('\n');
}

// С постером — фото с подписью, иначе текст. Telegram может не скачать картинку — тогда тоже текстом.
async function sendCard(env, chatId, it, head, keyboard) {
  const text = cardText(it, head);
  if (it.poster && text.length <= 1000) {
    const r = await tg(env, 'sendPhoto', { chat_id: chatId, photo: it.poster, caption: text, parse_mode: 'HTML', reply_markup: keyboard });
    if (r.ok) return r;
  }
  return tg(env, 'sendMessage', { chat_id: chatId, text, parse_mode: 'HTML', reply_markup: keyboard, link_preview_options: { is_disabled: true } });
}

const HELP = (origin) => ({
  text: [
    '<b>Картотека сериалов и фильмов</b>',
    '',
    'Пришлите ссылку на страницу сериала или фильма (Кинопоиск, IMDb, Википедия, онлайн-кинотеатр) — я достану название, постер и описание и положу карточку в вашу картотеку как «Буду смотреть».',
    'Можно несколько ссылок в одном сообщении или просто переслать пост со ссылкой.',
    '',
    'Под карточкой — кнопки статуса. Вся картотека — кнопка «Картотека» внизу или ниже.',
    'Та же картотека открывается в расширении браузера, если войти через Telegram.',
    '',
    '/list — что вы сейчас смотрите',
  ].join('\n'),
  reply_markup: { inline_keyboard: [[{ text: 'Открыть картотеку', web_app: { url: origin + '/app' } }]] },
});

/* ---------- Обработка ссылки ---------- */

async function parseLink(url) {
  const page = await fetchPage(url);
  const data = parse(page.html, page.finalUrl);
  if (looksBlocked(data)) throw new Error('сайт не отдал название страницы');
  if (!data.url) data.url = url;
  data.sourceUrl = url;
  return data;
}

function newItem(data) {
  const now = Date.now();
  const kind = data.kind === 'movie' ? 'movie' : 'series';
  return {
    id: uid(), createdAt: now, updatedAt: now, title: data.title, kind, status: 'planned', rating: null,
    season: kind === 'movie' ? 0 : 1, episode: 0, year: data.year, tags: data.tags || [], url: data.url,
    links: [], poster: data.poster || '', description: data.description || '', notes: '',
  };
}

// Добавляет ссылку к существующей карточке и дополняет пустые поля
function attach(it, data) {
  const x = { ...it, links: [...(it.links || [])] };
  const u = normUrl(data.url);
  if (u && !allLinks(x).some((l) => normUrl(l) === u)) {
    if (!x.url) x.url = data.url; else x.links.push(data.url);
  }
  x.links = x.links.slice(0, 20);
  if (!x.poster && data.poster) x.poster = data.poster;
  if (!x.description && data.description) x.description = data.description;
  if (!x.year && data.year) x.year = data.year;
  if (!x.tags?.length && data.tags?.length) x.tags = data.tags;
  x.updatedAt = Date.now();
  return x;
}

async function handleLink(env, origin, chatId, userId, url, items) {
  let data;
  try {
    data = await parseLink(url);
  } catch (err) {
    await tg(env, 'sendMessage', {
      chat_id: chatId, link_preview_options: { is_disabled: true },
      text: `Не получилось разобрать ${url}\n${err.message}.\n\nОткройте страницу в браузере и добавьте через расширение — оно читает страницу прямо из вкладки.`,
    });
    return;
  }

  const match = findMatch(items, data);
  if (match?.by === 'url') {
    await sendCard(env, chatId, match.item, 'Уже есть в картотеке', statusKeyboard(origin, match.item));
    return;
  }
  if (match) {
    const key = randKey();
    await env.DB.prepare('INSERT INTO bot_pending (key, user_id, data, created_at) VALUES (?1, ?2, ?3, ?4)')
      .bind(key, userId, JSON.stringify({ data, itemId: match.item.id }), Date.now()).run();
    await tg(env, 'sendMessage', {
      chat_id: chatId, parse_mode: 'HTML', link_preview_options: { is_disabled: true },
      text: `Похоже, это уже есть в картотеке:\n<b>${escapeHtml(match.item.title)}</b>${match.item.year ? ' (' + match.item.year + ')' : ''} — ${STATUS[match.item.status] || ''}\n\nПо ссылке: <b>${escapeHtml(data.title)}</b>${data.year ? ' (' + data.year + ')' : ''}`,
      reply_markup: { inline_keyboard: [
        [{ text: 'Добавить ссылку к этой карточке', callback_data: `l:${key}` }],
        [{ text: 'Это другое — добавить отдельно', callback_data: `n:${key}` }],
      ] },
    });
    return;
  }

  const it = await saveItem(env, userId, newItem(data));
  items.unshift(rowToItemLike(it));
  await sendCard(env, chatId, rowToItemLike(it), 'Добавлено в картотеку', statusKeyboard(origin, it));
}

// clean() хранит tags/links строками JSON — для ответа возвращаем массивы
function rowToItemLike(it) {
  return { ...it, tags: JSON.parse(it.tags || '[]'), links: JSON.parse(it.links || '[]') };
}

async function listWatching(env, origin, chatId, userId) {
  const items = await listItems(env, userId);
  const watching = items.filter((x) => x.status === 'watching');
  const planned = items.filter((x) => x.status === 'planned').length;
  const line = (x) => `• <b>${escapeHtml(x.title)}</b>${x.kind !== 'movie' ? ` — S${pad(x.season)}E${pad(x.episode)}` : ''}`;
  const text = items.length
    ? [`<b>Смотрю сейчас</b> (${watching.length})`, ...(watching.length ? watching.slice(0, 25).map(line) : ['пока ничего']),
      '', `Всего в картотеке: ${items.length}, в планах: ${planned}`].join('\n')
    : 'Картотека пока пуста. Пришлите ссылку на сериал или фильм.';
  await tg(env, 'sendMessage', {
    chat_id: chatId, text, parse_mode: 'HTML',
    reply_markup: { inline_keyboard: [[{ text: 'Открыть картотеку', web_app: { url: origin + '/app' } }]] },
  });
}

/* ---------- Кнопки ---------- */

async function handleCallback(env, origin, q) {
  const userId = String(q.from.id);
  const chatId = q.message?.chat?.id;
  const [act, a, b] = String(q.data || '').split(':');
  const answer = (text) => tg(env, 'answerCallbackQuery', { callback_query_id: q.id, text });

  if (act === 's') {
    const status = CODE_ST[a];
    const it = status && await getItem(env, userId, b);
    if (!it) return answer('Карточка не найдена — возможно, удалена');
    // Тот же статус: сообщение не меняется, просто подсказываем (иначе кажется, что кнопка не работает)
    if (it.status === status) return answer(`Уже «${STATUS[status]}»`);
    it.status = status;
    it.updatedAt = Date.now();
    await saveItem(env, userId, it);
    // Сначала отвечаем на нажатие — у кнопки сразу пропадают «часики», потом перерисовываем сообщение
    await answer(`✅ ${STATUS[status]}`);
    // Подпись с текущим статусом тоже обновим (у фото — caption, у текста — text)
    const text = cardText(it, null);
    if (q.message.photo) await tg(env, 'editMessageCaption', { chat_id: chatId, message_id: q.message.message_id, caption: text, parse_mode: 'HTML', reply_markup: statusKeyboard(origin, it) });
    else await tg(env, 'editMessageText', { chat_id: chatId, message_id: q.message.message_id, text, parse_mode: 'HTML', reply_markup: statusKeyboard(origin, it), link_preview_options: { is_disabled: true } });
    return;
  }

  if (act === 'l' || act === 'n') {
    const row = await env.DB.prepare('SELECT * FROM bot_pending WHERE key = ?1 AND user_id = ?2').bind(a, userId).first();
    if (!row || Date.now() - row.created_at > PENDING_TTL) return answer('Устарело — пришлите ссылку ещё раз');
    await env.DB.prepare('DELETE FROM bot_pending WHERE key = ?1').bind(a).run();
    await answer(act === 'l' ? 'Добавляю ссылку…' : 'Добавляю…');
    const { data, itemId } = JSON.parse(row.data);
    let it;
    if (act === 'l') {
      const old = await getItem(env, userId, itemId);
      if (!old) return answer('Карточка не найдена');
      it = rowToItemLike(await saveItem(env, userId, attach(old, data)));
    } else {
      it = rowToItemLike(await saveItem(env, userId, newItem(data)));
    }
    await tg(env, 'deleteMessage', { chat_id: chatId, message_id: q.message.message_id });
    await sendCard(env, chatId, it, act === 'l' ? 'Ссылка добавлена к карточке' : 'Добавлено отдельной карточкой', statusKeyboard(origin, it));
    return;
  }

  return answer('');
}

/* ---------- Вход ---------- */

export async function handleUpdate(update, env, origin) {
  if (update.callback_query) return handleCallback(env, origin, update.callback_query);

  const msg = update.message;
  if (!msg || !msg.from || msg.from.is_bot || msg.chat?.type !== 'private') return;
  const chatId = msg.chat.id;
  const text = msg.text || msg.caption || '';

  // Ссылки бывают и «спрятаны» под текст (entities text_link)
  const hidden = [...(msg.entities || []), ...(msg.caption_entities || [])]
    .filter((e) => e.type === 'text_link' && e.url).map((e) => e.url);
  const urls = [...new Set([...extractUrls(text), ...hidden.flatMap((u) => extractUrls(u))])];

  if (/^\/start\b|^\/help\b/.test(text) && !urls.length) {
    await tg(env, 'sendMessage', { chat_id: chatId, parse_mode: 'HTML', ...HELP(origin) });
    return;
  }

  const userId = await ensureUser(env, msg.from);

  if (/^\/list\b/.test(text)) return listWatching(env, origin, chatId, userId);

  if (!urls.length) {
    await tg(env, 'sendMessage', {
      chat_id: chatId,
      text: 'Пришлите ссылку на страницу сериала или фильма — добавлю в картотеку. /list — что вы смотрите сейчас.',
      reply_markup: { inline_keyboard: [[{ text: 'Открыть картотеку', web_app: { url: origin + '/app' } }]] },
    });
    return;
  }

  await tg(env, 'sendChatAction', { chat_id: chatId, action: 'typing' });
  // Старые незавершённые вопросы «добавить ссылку или отдельно» больше не нужны
  await env.DB.prepare('DELETE FROM bot_pending WHERE created_at < ?1').bind(Date.now() - PENDING_TTL).run();
  const items = await listItems(env, userId);
  for (const url of urls.slice(0, MAX_LINKS)) {
    await handleLink(env, origin, chatId, userId, url, items);
  }
  if (urls.length > MAX_LINKS) {
    await tg(env, 'sendMessage', { chat_id: chatId, text: `Разобрал первые ${MAX_LINKS} ссылок — остальные пришлите следующим сообщением.` });
  }
}
