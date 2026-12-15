'use strict';
// Картотека — веб-версия: своя картотека (та же, что в расширении и боте), каталог сериалов TMDB,
// добавление по ссылкам (парсер на сервере) и открытые подборки других людей. Вход — через Telegram.

const API = location.origin;
const TOKEN_KEY = 'kt_web_token';
const STATUS = { watching: 'Смотрю', planned: 'Буду смотреть', done: 'Просмотрено', paused: 'На паузе', dropped: 'Брошено' };
const ORDER = ['watching', 'planned', 'done', 'paused', 'dropped'];
const MINE_SORT = { added: 'Недавно добавленные', updated: 'Недавно изменённые', title: 'По названию', rating: 'По моей оценке', year: 'По году' };
const CAT_SORT = { popularity: 'По популярности', rating: 'По рейтингу', date: 'По дате выхода' };
const COUNTRY = {
  US: 'США', GB: 'Великобритания', KR: 'Южная Корея', JP: 'Япония', RU: 'Россия', FR: 'Франция', DE: 'Германия', ES: 'Испания',
  IT: 'Италия', CA: 'Канада', TR: 'Турция', IN: 'Индия', BR: 'Бразилия', MX: 'Мексика', SE: 'Швеция', DK: 'Дания', AU: 'Австралия',
  CN: 'Китай', TW: 'Тайвань', TH: 'Таиланд', CO: 'Колумбия', AR: 'Аргентина', NL: 'Нидерланды', NO: 'Норвегия', PL: 'Польша',
  BE: 'Бельгия', IE: 'Ирландия', NZ: 'Новая Зеландия', IL: 'Израиль', ZA: 'ЮАР', FI: 'Финляндия', IS: 'Исландия', AT: 'Австрия',
  CH: 'Швейцария', HK: 'Гонконг', CZ: 'Чехия', HU: 'Венгрия', PT: 'Португалия', CL: 'Чили', PH: 'Филиппины',
};

const ICONS = {
  logo: '<path d="M20.2 6 3 11l-.9-2.4c-.3-1.1.3-2.2 1.3-2.5l13.5-4c1.1-.3 2.2.3 2.5 1.3Z"/><path d="m6.2 5.3 3.1 3.9"/><path d="m12.4 3.4 3.1 4"/><path d="M3 11h18v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/>',
  plus: '<path d="M12 5v14"/><path d="M5 12h14"/>', minus: '<path d="M5 12h14"/>', check: '<path d="M20 6 9 17l-5-5"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
  tv: '<rect x="2" y="7" width="20" height="15" rx="2"/><path d="m17 2-5 5-5-5"/>',
  film: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 3v18M17 3v18M3 7.5h4M3 12h18M3 16.5h4M17 7.5h4M17 16.5h4"/>',
  star: '<path fill="currentColor" stroke="none" d="m12 2 3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z"/>',
  external: '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
  back: '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
  users: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>',
  chevron: '<path d="m9 18 6-6-6-6"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m21 21-4.3-4.3"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
  folder: '<path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.93a2 2 0 0 1-1.66-.9l-.82-1.2A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2Z"/>',
  grid: '<rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/>',
  edit: '<path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z"/>',
  trash: '<path d="M3 6h18"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>',
  send: '<path d="m22 2-7 20-4-9-9-4Z"/><path d="M22 2 11 13"/>',
  play: '<path fill="currentColor" stroke="none" d="M7 4v16l13-8z"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  sort: '<path d="m3 16 4 4 4-4"/><path d="M7 20V4"/><path d="M11 4h10"/><path d="M11 8h7"/><path d="M11 12h4"/>',
  puzzle: '<path d="M19.44 7.85c-.05.32.06.65.29.88l1.57 1.57c.47.47.7 1.09.7 1.7s-.23 1.24-.7 1.7l-1.61 1.62a.98.98 0 0 1-.84.27c-.47-.07-.8-.48-.97-.92a2.5 2.5 0 1 0-3.21 3.21c.44.17.85.5.92.97a.98.98 0 0 1-.27.84l-1.61 1.61a2.4 2.4 0 0 1-3.41 0l-1.57-1.57a1.03 1.03 0 0 0-.88-.29c-.49.07-.84.5-1.02.97a2.5 2.5 0 1 1-3.24-3.24c.47-.18.9-.53.97-1.02a1.03 1.03 0 0 0-.29-.88l-1.57-1.57a2.4 2.4 0 0 1 0-3.41L4.23 8.77c.24-.24.58-.35.92-.3.51.08.88.53 1.07 1.01a2.5 2.5 0 1 0 3.26-3.26c-.48-.2-.93-.56-1.01-1.07-.05-.34.06-.68.3-.92l1.53-1.53a2.4 2.4 0 0 1 3.4 0l1.57 1.57c.23.23.56.34.88.29.49-.07.84-.5 1.02-.97a2.5 2.5 0 1 1 3.24 3.24c-.47.18-.9.53-.97 1.02Z"/>',
  download: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/><path d="M12 15V3"/>',
  copy: '<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
};

const $ = (s, r = document) => r.querySelector(s);
// replaceChildren у узлов страницы понимает массивы и пропускает null/false (как el), а не пишет «null» текстом
const nativeReplace = Element.prototype.replaceChildren;
Element.prototype.replaceChildren = function (...c) {
  return nativeReplace.apply(this, c.flat(2).filter((x) => x !== null && x !== undefined && x !== false));
};
const pad = (n) => String(n || 0).padStart(2, '0');
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const plural = (n, a, b, c) => { const m10 = n % 10, m100 = n % 100; return m10 === 1 && m100 !== 11 ? a : m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? b : c; };
const seasonsLabel = (n) => `${n} ${plural(n, 'сезон', 'сезона', 'сезонов')}`;
const norm = (s) => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}]+/gu, '');
const isUrl = (u) => /^https?:\/\//i.test(u || '');
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
const tmdbUrl = (id) => `https://www.themoviedb.org/tv/${id}`;
const imdbUrl = (id) => `https://www.imdb.com/title/${id}/`;
const small = (u) => (u ? u.replace('/w500/', '/w342/') : '');

function icon(name, size = 16) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('width', size); s.setAttribute('height', size);
  s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '2');
  s.setAttribute('stroke-linecap', 'round'); s.setAttribute('stroke-linejoin', 'round'); s.setAttribute('class', 'ic');
  s.setAttribute('aria-hidden', 'true');
  s.innerHTML = ICONS[name] || '';
  return s;
}

// Обработчики хранятся в node._on, чтобы morph мог подменять их без пересоздания узлов
function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k.startsWith('on')) {
      const type = k.slice(2);
      if (!node._on) node._on = {};
      if (!node._on[type]) node.addEventListener(type, (e) => node._on[type]?.(e));
      node._on[type] = v;
    } else if (k === 'value' || k === 'checked') node[k] = v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c === null || c === undefined || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

// Обновляет узел a до вида b на месте: постеры и наведение мыши не сбрасываются (без мигания)
function morph(a, b) {
  if (a.nodeType !== b.nodeType || a.nodeName !== b.nodeName) { a.replaceWith(b); return; }
  if (a.nodeType === Node.TEXT_NODE) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return; }
  if (a.nodeType !== Node.ELEMENT_NODE) return;
  for (const { name } of [...a.attributes]) if (!b.hasAttribute(name)) a.removeAttribute(name);
  for (const { name, value } of [...b.attributes]) if (a.getAttribute(name) !== value) a.setAttribute(name, value);
  if (b._on) {
    for (const type of Object.keys(b._on)) {
      if (!a._on) a._on = {};
      if (!a._on[type]) a.addEventListener(type, (e) => a._on[type]?.(e));
    }
    a._on = { ...b._on };
  } else if (a._on) a._on = {};
  if (a.nodeName === 'SVG' || a.namespaceURI === 'http://www.w3.org/2000/svg') {
    if (a.innerHTML !== b.innerHTML) a.innerHTML = b.innerHTML;
    return;
  }
  const ac = [...a.childNodes], bc = [...b.childNodes];
  for (let i = 0; i < bc.length; i++) { if (i < ac.length) morph(ac[i], bc[i]); else a.append(bc[i]); }
  for (let i = bc.length; i < ac.length; i++) ac[i].remove();
}

function hashNum(s) {
  let h = 2166136261;
  for (const ch of String(s)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}
const cardCode = (it) => (it.kind === 'movie' ? 'MV' : 'SR') + '-' + String(hashNum(it.id) % 1000000).padStart(6, '0');
function barcode(seed, w = 74, h = 12) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', `0 0 ${w} ${h}`); s.setAttribute('width', w); s.setAttribute('height', h);
  s.setAttribute('class', 'barcode'); s.setAttribute('aria-hidden', 'true');
  let x = 0, n = hashNum(seed), out = '';
  while (x < w) {
    n = Math.imul(n ^ (n >>> 13), 1274126177) >>> 0;
    const bw = 1 + (n % 3), gap = 1 + ((n >>> 4) % 2);
    if (x + bw > w) break;
    out += `<rect x="${x}" y="0" width="${bw}" height="${h}" fill="currentColor"/>`;
    x += bw + gap;
  }
  s.innerHTML = out;
  return s;
}

let toastTimer;
function toast(text) {
  const t = $('#toast');
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

/* ---------- Состояние и сервер ---------- */

const S = {
  token: localStorage.getItem(TOKEN_KEY) || '',
  me: null, bot: '', items: [], loadedAt: 0,
  catalog: null, catalogP: null, shows: new Map(), cols: [],
  mine: { q: '', kind: 'all', status: 'all', sort: 'added' },
  cat: { col: '', q: '', genres: [], countries: [], sort: 'popularity', hideMine: false },
  parse: { text: '', rows: [] },
};

async function api(path, opts = {}) {
  const headers = {};
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (S.token) headers.Authorization = 'Bearer ' + S.token;
  const r = await fetch(API + path, { method: opts.method || 'GET', headers, body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined });
  const d = await r.json().catch(() => ({}));
  if (r.status === 401 && S.token && !path.startsWith('/auth')) { signedOut(); throw new Error('Сессия истекла — войдите снова'); }
  if (!r.ok) throw new Error(d.error || `Ошибка ${r.status}`);
  return d;
}

async function loadItems() {
  const d = await api('/items');
  S.items = d.items || [];
  S.loadedAt = Date.now();
  itemsChanged();
}

// Правки уходят на сервер по очереди; ответ сервера — полный список, свежие локальные правки не теряем
let chain = Promise.resolve();
function queueSync(body) {
  chain = chain.then(async () => {
    try {
      const d = await api('/sync', { method: 'POST', body });
      const local = new Map(S.items.map((i) => [i.id, i]));
      S.items = (d.items || []).map((s) => { const l = local.get(s.id); return l && l.updatedAt > s.updatedAt ? l : s; });
      S.loadedAt = Date.now();
      itemsChanged();
    } catch (e) {
      toast('Не сохранилось: ' + e.message);
    }
  });
  return chain;
}

function saveItem(it) {
  const x = { ...it, updatedAt: Math.max(Date.now(), (it.updatedAt || 0) + 1) };
  const i = S.items.findIndex((y) => y.id === x.id);
  if (i >= 0) S.items[i] = x; else S.items.unshift(x);
  itemsChanged();
  queueSync({ upserts: [x] });
  return x;
}

function deleteItem(id) {
  S.items = S.items.filter((x) => x.id !== id);
  itemsChanged();
  queueSync({ deletes: [{ id, updatedAt: Date.now() }] });
}

const getItem = (id) => S.items.find((x) => x.id === id);
function patch(id, fn) {
  const it = getItem(id);
  if (!it) return;
  const x = { ...it, tags: [...(it.tags || [])], links: [...(it.links || [])] };
  fn(x);
  saveItem(x);
}
const bump = (id, d) => patch(id, (x) => { x.episode = Math.max(0, (x.episode || 0) + d); if (d > 0 && x.status === 'planned') x.status = 'watching'; });
const nextSeason = (id) => patch(id, (x) => { x.season = (x.season || 0) + 1; x.episode = 0; });
const setStatus = (id, st) => patch(id, (x) => { x.status = st; });

// Поиск своих карточек: по ссылке TMDB / IMDb, затем по названию (± год)
let IDX = { tmdb: new Map(), imdb: new Map(), url: new Map(), title: new Map() };
function reindex() {
  IDX = { tmdb: new Map(), imdb: new Map(), url: new Map(), title: new Map() };
  for (const it of S.items) {
    for (const u of [it.url, ...(it.links || [])]) {
      if (!u) continue;
      IDX.url.set(normUrl(u), it);
      const t = u.match(/themoviedb\.org\/tv\/(\d+)/); if (t) IDX.tmdb.set(t[1], it);
      const m = u.match(/imdb\.com\/title\/(tt\d+)/); if (m) IDX.imdb.set(m[1], it);
    }
    const k = norm(it.title);
    if (k) (IDX.title.get(k) || IDX.title.set(k, []).get(k)).push(it);
  }
}
function normUrl(u) {
  try { const x = new URL(u); return (x.hostname.replace(/^www\./, '') + x.pathname.replace(/\/+$/, '')).toLowerCase(); } catch { return String(u).toLowerCase(); }
}
function findByTitle(title, year, kind) {
  const y = Number(year) || null;
  return (IDX.title.get(norm(title)) || []).find((it) => (!kind || (it.kind || 'series') === kind) && (!it.year || !y || Math.abs(it.year - y) <= 1)) || null;
}
function findShowInMine(show) {
  return IDX.tmdb.get(String(show.id)) || (show.imdbId && IDX.imdb.get(show.imdbId)) || findByTitle(show.title, show.year, 'series');
}
function findItemMatch(it) {
  for (const u of [it.url, ...(it.links || [])]) { if (u && IDX.url.get(normUrl(u))) return IDX.url.get(normUrl(u)); }
  return findByTitle(it.title, it.year, it.kind || 'series');
}

function itemsChanged() {
  reindex();
  renderNav();
  cur?.view?.update?.();
}

function showGenres(s) { return s.genres && s.genres !== '—' ? s.genres.split(', ') : []; }

function itemFromShow(show, status) {
  const now = Date.now();
  return {
    id: uid(), createdAt: now, updatedAt: now, title: show.title, kind: 'series', status, rating: null,
    season: status === 'done' ? (show.seasons || 1) : 1, episode: 0,
    year: /^\d{4}$/.test(show.year) ? Number(show.year) : null,
    tags: showGenres(show).slice(0, 6), url: tmdbUrl(show.id), links: show.imdbId ? [imdbUrl(show.imdbId)] : [],
    poster: show.posterUrl || '', description: (show.overview || '').slice(0, 2000), notes: '',
  };
}

function addShow(show, status) {
  if (!S.me) return askLogin('Чтобы добавлять сериалы в свою картотеку, войдите через Telegram.');
  if (findShowInMine(show)) return;
  saveItem(itemFromShow(show, status));
  toast(`Добавлено: ${show.title} — ${STATUS[status]}`);
}

/* ---------- Каталог ---------- */

function loadCatalog() {
  if (S.catalog) return Promise.resolve();
  S.catalogP ||= fetch('catalog/shows.json').then((r) => { if (!r.ok) throw new Error('каталог ' + r.status); return r.json(); }).then((d) => {
    S.catalog = d;
    const all = new Map();
    S.cols = Object.entries(d.collections).map(([id, c]) => {
      for (const s of c.shows) if (!all.has(s.id)) all.set(s.id, s);
      return { id, label: c.label, shows: c.shows };
    });
    S.shows = all;
    S.cols.unshift({ id: 'all', label: 'Все сериалы', shows: [...all.values()].sort((a, b) => b.popularity - a.popularity) });
    renderNav();
  }).catch((e) => { S.catalogP = null; throw e; });
  return S.catalogP;
}

/* Люди каталога: актёры, создатели, режиссёры, сценаристы. Индекс строится один раз, по id из TMDB */
const ROLE = { cast: 'В ролях', creator: 'Создатель', director: 'Режиссёр', writer: 'Сценарист' };
const ROLE_FIELD = { cast: 'cast', creator: 'creators', director: 'directors', writer: 'writers' };
let PEOPLE = null;
function peopleIndex() {
  if (PEOPLE) return PEOPLE;
  PEOPLE = new Map();
  for (const show of S.shows.values()) {
    for (const [role, field] of Object.entries(ROLE_FIELD)) {
      for (const p of show[field] || []) {
        if (!p.id) continue;
        let person = PEOPLE.get(p.id);
        if (!person) PEOPLE.set(p.id, person = { id: p.id, name: p.name, photoUrl: p.photoUrl, credits: new Map() });
        if (!person.photoUrl && p.photoUrl) person.photoUrl = p.photoUrl;
        let c = person.credits.get(show.id);
        if (!c) person.credits.set(show.id, c = { show, roles: [], character: '', eps: 0 });
        if (!c.roles.includes(role)) c.roles.push(role);
        if (role === 'cast' && p.character) c.character = p.character;
        c.eps = Math.max(c.eps, p.eps || 0);
      }
    }
  }
  return PEOPLE;
}

// Подпись к работе человека: «Уолтер Уайт · 62 серии» или «Режиссёр, сценарист · 5 серий»
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
// TMDB пишет «Self» / «Himself», когда человек играет самого себя
const charName = (ch) => (/^(self|himself|herself|themselves)\b/i.test(ch || '') ? 'В роли себя' : ch || '');

function creditLabel(c) {
  const jobs = c.roles.filter((r) => r !== 'cast').map((r) => ROLE[r].toLowerCase());
  const parts = [];
  if (c.roles.includes('cast')) parts.push(charName(c.character) || 'В ролях');
  if (jobs.length) parts.push(jobs.join(', '));
  const s = parts.join(' · ');
  return cap(s) + (c.eps ? ` · ${c.eps} ${plural(c.eps, 'серия', 'серии', 'серий')}` : '');
}

function catalogMatch(title, year) {
  if (!S.catalog) return null;
  const k = norm(title);
  if (!k) return null;
  const y = Number(year) || null;
  let best = null;
  for (const s of S.shows.values()) {
    if (norm(s.title) !== k) continue;
    if (y && s.year && Math.abs(Number(s.year) - y) > 1) continue;
    if (!best || s.popularity > best.popularity) best = s;
  }
  return best;
}

/* ---------- Всплывающее меню ---------- */

let menuEl = null;
function closeMenu() { if (menuEl) { menuEl.remove(); menuEl = null; } }
// opts() → [{ value, label, sel, dot, icon, n }]; multi — меню не закрывается после выбора
function openMenu(anchor, opts, onPick, multi = false) {
  if (menuEl && menuEl._anchor === anchor) { closeMenu(); return; }
  closeMenu();
  const m = el('div', { class: 'menu', role: 'menu' });
  m._anchor = anchor;
  const build = () => m.replaceChildren(...opts().map((o) => el('button', {
    class: o.sel ? 'sel' : '', role: 'menuitem', type: 'button',
    onclick: (e) => { e.stopPropagation(); onPick(o.value); if (multi) build(); else closeMenu(); },
  },
  multi ? el('span', { class: 'box' }, o.sel ? icon('check', 11) : null) : null,
  o.dot ? el('span', { class: 'dot st-' + o.dot }) : null,
  o.icon ? icon(o.icon, 15) : null,
  o.label,
  o.n !== undefined ? el('span', { class: 'mi-n' }, o.n) : (!multi && o.sel ? el('span', { class: 'mi-n' }, icon('check', 14)) : null))));
  build();
  document.body.append(m);
  const r = anchor.getBoundingClientRect();
  const w = Math.max(m.offsetWidth, r.width);
  m.style.minWidth = w + 'px';
  m.style.left = Math.max(8, Math.min(r.left, innerWidth - w - 8)) + 'px';
  const h = m.offsetHeight;
  m.style.top = (r.bottom + 6 + h > innerHeight - 8 && r.top - h - 6 > 8 ? r.top - h - 6 : r.bottom + 6) + 'px';
  menuEl = m;
}
document.addEventListener('mousedown', (e) => {
  if (menuEl && !menuEl.contains(e.target) && !menuEl._anchor.contains(e.target)) closeMenu();
});
window.addEventListener('scroll', (e) => { if (menuEl && !menuEl.contains(e.target)) closeMenu(); }, true);
window.addEventListener('resize', closeMenu);
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { if (menuEl) closeMenu(); else if (!$('#modal').hidden) closeModal(); }
  if (e.key === '/' && !/INPUT|TEXTAREA/.test(document.activeElement?.tagName || '')) {
    const s = $('.search input');
    if (s) { e.preventDefault(); s.focus(); }
  }
});

const statusOpts = (current) => () => ORDER.map((st) => ({ value: st, label: STATUS[st], dot: st, sel: st === current }));

function statusBtn(it) {
  return el('button', {
    class: `badge st-${it.status}`, type: 'button', title: 'Сменить статус',
    onclick: (e) => { e.stopPropagation(); openMenu(e.currentTarget, statusOpts(it.status), (st) => setStatus(it.id, st)); },
  }, STATUS[it.status], icon('chevron', 12));
}

// Кнопка-список (сортировка, жанры, страны)
function dropdown(label, { count = 0, opts, onPick, multi = false, iconName }) {
  return el('button', {
    class: 'dd' + (count ? ' on' : ''), type: 'button',
    onclick: (e) => openMenu(e.currentTarget, opts, onPick, multi),
  }, iconName ? icon(iconName, 14) : null, label, count ? el('span', { class: 'cnt' }, count) : null, icon('chevron', 12));
}

/* ---------- Окно ---------- */

function openModal(...children) {
  const m = $('#modal');
  const box = el('div', { class: 'dialog glass', role: 'dialog', 'aria-modal': 'true' }, ...children);
  m.replaceChildren(box);
  m.hidden = false;
  m._on = { mousedown: (e) => { if (e.target === m) closeModal(); } };
  if (!m._bound) { m.addEventListener('mousedown', (e) => m._on?.mousedown?.(e)); m._bound = true; }
  return box;
}
function closeModal() { const m = $('#modal'); m.hidden = true; m.replaceChildren(); closeMenu(); }

/* ---------- Вход через Telegram ---------- */

function askLogin(reason) {
  const box = el('div', { class: 'tg-box' }, S.bot ? el('div', { class: 'spin sm' }) : el('p', {}, 'Вход через Telegram сейчас недоступен.'));
  openModal(
    el('div', { class: 'hud' }, 'AUTH // ', el('b', {}, 'TELEGRAM')),
    el('h3', {}, 'Вход в картотеку'),
    el('p', { style: 'margin:0;color:var(--muted)' }, reason || 'Войдите через Telegram — картотека будет общей с расширением, Mini App и ботом.'),
    box,
    el('div', { class: 'foot' }, el('span', { class: 'sp' }), el('button', { class: 'ghost', onclick: closeModal }, 'Отмена')),
  );
  if (!S.bot) return;
  const s = document.createElement('script');
  s.async = true;
  s.src = 'https://telegram.org/js/telegram-widget.js?22';
  s.setAttribute('data-telegram-login', S.bot);
  s.setAttribute('data-size', 'large');
  s.setAttribute('data-radius', '0');
  s.setAttribute('data-request-access', 'write');
  s.setAttribute('data-userpic', 'true');
  s.setAttribute('data-lang', 'ru');
  s.setAttribute('data-onauth', 'onTgAuth(user)');
  s.onload = () => box.querySelector('.spin')?.remove();
  box.append(s);
}

window.onTgAuth = async (user) => {
  try {
    const r = await fetch(API + '/auth/web', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(user) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || 'Вход не удался');
    S.token = d.token;
    localStorage.setItem(TOKEN_KEY, d.token);
    S.me = d.user;
    closeModal();
    await loadItems();
    renderAccount();
    rerender();
    toast('Вы вошли: ' + d.user.name);
  } catch (e) {
    toast(e.message);
  }
};

function signedOut() {
  S.token = ''; S.me = null; S.items = [];
  localStorage.removeItem(TOKEN_KEY);
  reindex();
  renderAccount();
  renderNav();
}

async function logout() {
  try { await api('/auth/logout', { method: 'POST', body: {} }); } catch { /* всё равно выходим */ }
  signedOut();
  rerender();
  toast('Вы вышли');
}

/* ---------- Боковая панель ---------- */

function avatar(p, cls = 'ava') {
  return el('span', { class: cls }, p.photo ? el('img', { src: p.photo, alt: '', referrerpolicy: 'no-referrer' }) : (p.name || '?').trim().charAt(0).toUpperCase());
}

function renderAccount() {
  const box = $('#account');
  if (!S.me) {
    box.replaceChildren(el('div', { class: 'acct glass' },
      el('div', { class: 'hud' }, 'ACCESS // ', el('b', {}, 'GUEST')),
      el('p', {}, 'Каталог открыт всем. Чтобы вести свою картотеку, войдите — она общая с расширением и ботом.'),
      el('button', { class: 'primary', onclick: () => askLogin() }, icon('send', 15), 'Войти через Telegram')));
    return;
  }
  const sw = el('button', {
    class: 'sw' + (S.me.public ? ' on' : ''), role: 'switch', 'aria-checked': String(!!S.me.public), title: 'Показывать мою картотеку в «Подборках»',
    onclick: async (e) => {
      e.stopPropagation();
      const on = !S.me.public;
      try {
        const d = await api('/me/public', { method: 'POST', body: { public: on } });
        S.me.public = d.public; S.me.publicId = d.publicId;
        renderAccount();
        if (cur?.route?.name === 'people') rerender();
        toast(on ? 'Ваша картотека открыта в подборках' : 'Картотека скрыта из подборок');
      } catch (err) { toast(err.message); }
    },
  });
  box.replaceChildren(el('div', { class: 'acct glass' },
    el('div', { class: 'acct-top' }, avatar(S.me), el('span', { class: 'acct-name' }, S.me.name),
      el('button', { class: 'sq ghost', title: 'Выйти', onclick: logout }, icon('logout', 15))),
    el('label', { class: 'share', onclick: (e) => { if (e.target !== sw) sw.click(); } }, el('span', { class: 't' }, 'Открыть мою картотеку в подборках'), sw),
    S.bot ? el('a', { class: 'btn ghost', href: `https://t.me/${S.bot}`, target: '_blank', rel: 'noopener' }, icon('send', 14), 'Бот и Mini App') : null));
}

function renderNav() {
  const r = parseHash();
  const link = (href, ic, label, n, on) => el('a', { href, class: on ? 'on' : '' }, icon(ic, 16), label, n !== undefined ? el('span', { class: 'n' }, n) : null);
  const nav = $('#nav');
  nav.replaceChildren(
    el('div', { class: 'nav-h hud' }, 'Моё', el('span', { class: 'rule' })),
    link('#/', 'folder', 'Моя картотека', S.me ? S.items.length : undefined, r.name === 'mine'),
    link('#/links', 'link', 'Добавить по ссылке', undefined, r.name === 'links'),
    link('#/people', 'users', 'Подборки людей', undefined, r.name === 'people'),
    link('#/install', 'puzzle', 'Расширение для браузера', undefined, r.name === 'install'),
    el('div', { class: 'nav-h hud' }, 'Каталог сериалов', el('span', { class: 'rule' })),
    ...(S.cols.length ? S.cols : [{ id: 'all', label: 'Все сериалы' }]).map((c) =>
      link('#/catalog/' + c.id, c.id === 'all' ? 'grid' : 'tv', c.label, c.shows?.length, (r.name === 'catalog' || r.name === 'show') && (r.arg || 'all') === c.id && r.name === 'catalog')),
  );
}

/* ---------- Маршруты ---------- */

function parseHash() {
  const [name, ...rest] = location.hash.replace(/^#\/?/, '').split('/');
  return { name: name || 'mine', arg: rest.length ? decodeURIComponent(rest.join('/')) : '' };
}

const VIEWS = { mine: viewMine, catalog: viewCatalog, show: viewShow, links: viewLinks, people: viewPeople, install: viewInstall, name: viewName };
let cur = null;   // { hash, node, view, route }
let saved = null; // последний список (каталог, картотека) — при возврате «назад» он показывается как был, с прокруткой
let seq = 0;

async function route() {
  closeMenu();
  if (!$('#modal').hidden) closeModal();
  const hash = location.hash || '#/';
  const r = parseHash();
  if (!VIEWS[r.name]) { location.hash = '#/'; return; }
  if (cur) { cur.y = scrollY; if (cur.view?.keep) saved = cur; }
  renderNav();
  const main = $('#main');
  if (saved && saved.hash === hash && cur !== saved) {
    cur = saved; saved = null;
    main.replaceChildren(cur.node);
    cur.view.update?.();
    scrollTo(0, cur.y || 0);
    return;
  }
  const node = el('div');
  main.replaceChildren(node);
  scrollTo(0, 0);
  const my = ++seq;
  cur = { hash, node, view: {}, route: r };
  const view = (await VIEWS[r.name](node, r.arg)) || {};
  if (my === seq) cur.view = view;
}

function rerender() { saved = null; cur = null; route(); }

function topBar(title, hudParts, ...extra) {
  return el('header', { class: 'top' },
    el('div', { class: 'top-t' }, el('h2', {}, title), el('div', { class: 'hud' }, ...hudParts)),
    ...extra);
}

function searchBox(value, placeholder, onInput) {
  return el('label', { class: 'search' }, icon('search', 15),
    el('input', { type: 'search', value, placeholder, oninput: (e) => onInput(e.currentTarget.value) }));
}

function emptyState(iconName, title, text, ...btns) {
  return el('div', { class: 'empty' }, el('div', { class: 'bx' }, icon(iconName, 34)), el('b', {}, title), text,
    btns.length ? el('div', { class: 'btns' }, ...btns) : null);
}

function loginGate(node, title, text) {
  node.replaceChildren(
    topBar(title, ['ACCESS // ', el('b', {}, 'LOCKED')]),
    emptyState('user', 'Нужен вход', text,
      el('button', { class: 'primary', onclick: () => askLogin() }, icon('send', 15), 'Войти через Telegram'),
      el('a', { class: 'btn', href: '#/catalog/all' }, icon('grid', 15), 'Открыть каталог')));
  return {};
}

/* ---------- Моя картотека ---------- */

function mineCard(it, ro = false) {
  const movie = it.kind === 'movie';
  const links = [it.url, ...(it.links || [])].filter(isUrl);
  const meta = [icon(movie ? 'film' : 'tv', 13), movie ? 'Фильм' : 'Сериал'];
  if (it.year) meta.push(' · ', String(it.year));
  if (it.rating !== null && it.rating !== undefined) meta.push(' · ', el('span', { class: 'rt' }, icon('star', 12), String(it.rating)));
  const open = ro ? null : () => openEdit(it.id);
  return el('li', { class: 'card glass', 'data-id': it.id },
    el('div', { class: 'poster', onclick: open, style: ro ? null : 'cursor:pointer' },
      it.poster ? el('img', { src: it.poster, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }) : (it.title || '?').charAt(0).toUpperCase()),
    el('div', { class: 'body' },
      el('div', { class: 'chud hud' }, 'ID: ', cardCode(it), el('span', { class: 'mh' }),
        movie ? null : el('span', {}, `S${pad(it.season)} `, el('b', {}, it.status === 'watching' ? 'ACTIVE' : '')), barcode(it.id)),
      el('div', { class: 'head' },
        el('div', { class: 'title', onclick: open, title: ro ? it.title : 'Открыть карточку' }, it.title),
        ro ? el('span', { class: `badge st-${it.status}` }, STATUS[it.status]) : statusBtn(it)),
      el('div', { class: 'meta' }, ...meta),
      it.description ? el('div', { class: 'desc' }, it.description) : null,
      (it.tags || []).length ? el('div', { class: 'tags' }, ...it.tags.slice(0, 5).map((t) => el('span', { class: 'tag' }, t))) : null,
      !ro && it.notes ? el('div', { class: 'notes' }, it.notes) : null,
      el('div', { class: 'row' },
        movie
          ? el('span', { class: 'ep plain' }, it.status === 'done' ? 'Просмотрен' : 'Фильм')
          : ro
            ? el('span', { class: 'ep plain' }, `S${pad(it.season)} · E${pad(it.episode)}`)
            : [
              el('button', { class: 'sq', title: 'Серия назад', onclick: () => bump(it.id, -1) }, icon('minus', 14)),
              el('span', { class: 'ep' }, `S${pad(it.season)} · E${pad(it.episode)}`),
              el('button', { class: 'sq', title: 'Следующая серия', onclick: () => bump(it.id, 1) }, icon('plus', 14)),
              el('button', { title: 'Следующий сезон', onclick: () => nextSeason(it.id) }, 'Сезон +'),
            ],
        el('span', { class: 'sp' }),
        ro ? el('span', { class: 'take-slot' }) : null,
        links.length ? el('button', {
          title: 'Ссылки', class: links.length > 1 ? '' : 'sq',
          onclick: (e) => {
            if (links.length === 1) return window.open(links[0], '_blank', 'noopener');
            openMenu(e.currentTarget, () => links.map((u) => ({ value: u, label: host(u), icon: 'external' })), (u) => window.open(u, '_blank', 'noopener'));
          },
        }, icon('external', 14), links.length > 1 ? String(links.length) : null) : null,
        ro ? null : el('button', { class: 'sq', title: 'Изменить', onclick: () => openEdit(it.id) }, icon('edit', 14)))));
}

function viewMine(node) {
  if (!S.me) return loginGate(node, 'Моя картотека', 'Войдите через Telegram — и здесь будут ваши сериалы и фильмы, те же, что в расширении и боте.');
  const st = S.mine;
  const qty = el('b'), act = el('b'), sync = el('b', {}, 'CLOUD');
  const bar = el('div', { class: 'bar' });
  const list = el('ul', { class: 'grid-mine' });
  const empty = el('div');
  const nodes = new Map();
  node.replaceChildren(
    topBar('Моя картотека', ['QTY: ', qty, ' // WATCHING: ', act, ' // SYNC: ', sync],
      searchBox(st.q, 'Поиск по названию, жанрам, заметкам…  ( / )', (v) => { st.q = v; update(); }),
      el('button', { class: 'primary', onclick: () => openEdit(null) }, icon('plus', 15), 'Добавить'),
      el('a', { class: 'btn', href: '#/links' }, icon('link', 15), 'По ссылке')),
    bar, list, empty);

  function filtered() {
    const q = norm(st.q);
    const out = S.items.filter((it) => (st.kind === 'all' || (it.kind || 'series') === st.kind)
      && (st.status === 'all' || it.status === st.status)
      && (!q || norm([it.title, ...(it.tags || []), it.notes, it.description].join(' ')).includes(q)));
    const by = {
      added: (a, b) => (b.createdAt || 0) - (a.createdAt || 0),
      updated: (a, b) => b.updatedAt - a.updatedAt,
      title: (a, b) => a.title.localeCompare(b.title, 'ru'),
      rating: (a, b) => (b.rating ?? -1) - (a.rating ?? -1),
      year: (a, b) => (b.year || 0) - (a.year || 0),
    }[st.sort];
    return out.sort(by);
  }

  function update() {
    if (!S.me) return rerender();
    const byKind = S.items.filter((it) => st.kind === 'all' || (it.kind || 'series') === st.kind);
    const chip = (label, on, n, fn) => el('button', { class: 'chip' + (on ? ' on' : ''), onclick: fn }, label, n !== undefined ? el('b', {}, ' ' + n) : null);
    bar.replaceChildren(
      el('div', { class: 'chips' },
        ...[['all', 'Всё'], ['series', 'Сериалы'], ['movie', 'Фильмы']].map(([k, l]) => chip(l, st.kind === k, undefined, () => { st.kind = k; update(); }))),
      el('span', { class: 'sp' }),
      dropdown(MINE_SORT[st.sort], { iconName: 'sort', opts: () => Object.entries(MINE_SORT).map(([v, l]) => ({ value: v, label: l, sel: v === st.sort })), onPick: (v) => { st.sort = v; update(); } }),
      el('div', { class: 'chips', style: 'flex-basis:100%' },
        chip('Все', st.status === 'all', byKind.length, () => { st.status = 'all'; update(); }),
        ...ORDER.map((s) => chip(STATUS[s], st.status === s, byKind.filter((it) => it.status === s).length, () => { st.status = s; update(); }))));
    qty.textContent = S.items.length;
    act.textContent = S.items.filter((it) => it.status === 'watching').length;
    const data = filtered();
    const keep = new Set();
    const want = data.map((it) => {
      keep.add(it.id);
      const sig = JSON.stringify(it);
      const e = nodes.get(it.id);
      if (e && e.sig === sig) return e.node;
      const fresh = mineCard(it);
      if (e) { morph(e.node, fresh); e.sig = sig; return e.node; }
      nodes.set(it.id, { sig, node: fresh });
      return fresh;
    });
    for (const [id, e] of nodes) if (!getItem(id)) { e.node.remove(); nodes.delete(id); }
    want.forEach((n, i) => { if (list.children[i] !== n) list.insertBefore(n, list.children[i] || null); });
    while (list.children.length > want.length) list.lastElementChild.remove();
    empty.replaceChildren(...(data.length ? [] : [S.items.length
      ? emptyState('search', 'Ничего не найдено', 'Попробуйте другой запрос или фильтр.')
      : emptyState('folder', 'Картотека пуста', 'Добавьте сериал из каталога, по ссылке или вручную.',
        el('a', { class: 'btn primary', href: '#/catalog/all' }, icon('grid', 15), 'Открыть каталог'),
        el('a', { class: 'btn', href: '#/links' }, icon('link', 15), 'Добавить по ссылке'))]));
  }
  update();
  return { keep: true, update };
}

/* ---------- Форма карточки ---------- */

function openEdit(id, preset) {
  const it = id ? getItem(id) : null;
  if (id && !it) return;
  if (!S.me) return askLogin();
  const d = it || {
    id: uid(), title: '', kind: 'series', status: 'planned', rating: null, season: 1, episode: 0, year: null,
    tags: [], url: '', links: [], poster: '', description: '', notes: '', createdAt: Date.now(), ...(preset || {}),
  };
  let kind = d.kind || 'series';
  let status = d.status;
  const f = {
    title: el('input', { value: d.title, placeholder: 'Например: Шерлок', maxlength: '200' }),
    season: el('input', { type: 'number', min: '0', value: String(d.season ?? 0) }),
    episode: el('input', { type: 'number', min: '0', value: String(d.episode ?? 0) }),
    year: el('input', { type: 'number', min: '1800', max: '2200', value: d.year ? String(d.year) : '', placeholder: '2024' }),
    rating: el('input', { type: 'number', min: '0', max: '10', value: d.rating ?? '', placeholder: '0–10' }),
    poster: el('input', { value: d.poster || '', placeholder: 'https://…/poster.jpg' }),
    tags: el('input', { value: (d.tags || []).join(', '), placeholder: 'драма, детектив' }),
    links: el('textarea', { rows: '3', placeholder: 'По одной ссылке в строке' }),
    description: el('textarea', { rows: '3' }),
    notes: el('textarea', { rows: '3', placeholder: 'Только для вас — в подборках не видны' }),
  };
  f.links.value = [d.url, ...(d.links || [])].filter(Boolean).join('\n');
  f.description.value = d.description || '';
  f.notes.value = d.notes || '';
  const kindSeg = el('div', { class: 'seg' });
  const paintKind = () => {
    kindSeg.replaceChildren(...[['series', 'Сериал'], ['movie', 'Фильм']].map(([k, l]) =>
      el('button', { type: 'button', class: kind === k ? 'on' : '', onclick: () => { kind = k; paintKind(); } }, l)));
    f.season.closest('label')?.toggleAttribute('hidden', kind === 'movie');
    f.episode.closest('label')?.toggleAttribute('hidden', kind === 'movie');
  };
  const stBtn = el('button', { type: 'button' });
  const paintStatus = () => {
    stBtn.className = `badge st-${status}`;
    stBtn.replaceChildren(STATUS[status], icon('chevron', 12));
  };
  stBtn.addEventListener('click', (e) => openMenu(e.currentTarget, statusOpts(status), (v) => { status = v; paintStatus(); }));
  paintStatus();
  const lab = (t, input, cls) => el('label', { class: 'f' + (cls ? ' ' + cls : '') }, el('span', {}, t), input);
  const delBtn = it ? el('button', {
    class: 'danger ghost', type: 'button',
    onclick: (e) => {
      const b = e.currentTarget;
      if (!b.dataset.sure) { b.dataset.sure = '1'; b.replaceChildren(icon('trash', 14), 'Точно удалить?'); return; }
      deleteItem(it.id);
      closeModal();
      toast('Удалено: ' + it.title);
    },
  }, icon('trash', 14), 'Удалить') : null;
  const match = d.title ? catalogMatch(d.title, d.year) : null;

  const box = openModal(
    el('div', { class: 'hud' }, it ? `ID: ${cardCode(it)} // ` : 'NEW // ', el('b', {}, it ? 'EDIT' : 'CREATE')),
    el('h3', {}, it ? 'Карточка' : 'Новая карточка'),
    lab('Название', f.title),
    el('div', { class: 'foot' }, kindSeg, stBtn, match ? el('a', { class: 'btn ghost', href: '#/show/' + match.id }, icon('grid', 14), 'В каталоге') : null),
    el('div', { class: 'grid4' }, lab('Сезон', f.season), lab('Серия', f.episode), lab('Год', f.year), lab('Оценка', f.rating)),
    el('div', { class: 'grid2' }, lab('Постер (ссылка)', f.poster), lab('Жанры, теги', f.tags)),
    lab('Ссылки', f.links),
    lab('Описание', f.description),
    lab('Заметки', f.notes),
    el('div', { class: 'foot' },
      el('button', { class: 'primary', type: 'button', onclick: save }, icon('check', 15), 'Сохранить'),
      el('button', { class: 'ghost', type: 'button', onclick: closeModal }, 'Отмена'),
      el('span', { class: 'sp' }), delBtn));
  paintKind();
  setTimeout(() => (it ? null : f.title.focus()), 30);
  box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) save(); });

  function save() {
    const title = f.title.value.trim();
    if (!title) { f.title.focus(); toast('Нужно название'); return; }
    const num = (v, min, max) => { if (v === '' || v === null) return null; const n = Math.round(Number(v)); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : null; };
    const links = [...new Set(f.links.value.split(/\s+/).map((s) => s.trim()).filter(isUrl))];
    const poster = f.poster.value.trim();
    saveItem({
      ...d, title, kind, status,
      season: kind === 'movie' ? 0 : (num(f.season.value, 0, 10000) ?? 0),
      episode: kind === 'movie' ? 0 : (num(f.episode.value, 0, 100000) ?? 0),
      year: num(f.year.value, 1800, 2200), rating: num(f.rating.value, 0, 10),
      poster: isUrl(poster) ? poster : '',
      tags: f.tags.value.split(',').map((s) => s.trim()).filter(Boolean).slice(0, 30),
      url: links[0] || '', links: links.slice(1),
      description: f.description.value.trim(), notes: f.notes.value.trim(),
    });
    closeModal();
    toast(it ? 'Сохранено' : 'Добавлено: ' + title);
  }
}

/* ---------- Каталог сериалов ---------- */

function groupByYear(shows) {
  const map = new Map();
  const sec = (y) => map.get(y) || map.set(y, { year: y, debut: [], returns: [] }).get(y);
  for (const s of shows) {
    const dy = /^\d{4}$/.test(s.year) ? Number(s.year) : null;
    sec(dy).debut.push(s);
    for (const ls of s.laterSeasons || []) {
      if (!ls.year || ls.year === dy) continue;
      const g = sec(ls.year);
      const ex = g.returns.find((r) => r.show.id === s.id);
      if (ex) ex.season = Math.max(ex.season, ls.n); else g.returns.push({ show: s, season: ls.n });
    }
  }
  return [...map.values()].sort((a, b) => (a.year === null ? 1 : b.year === null ? -1 : b.year - a.year));
}

function paintAdd(b, show) {
  const it = findShowInMine(show);
  b.className = 'sadd' + (it ? ` in st-${it.status}` : '');
  b.title = it ? `В картотеке: ${STATUS[it.status]}` : 'Добавить в картотеку';
  b.replaceChildren(icon(it ? 'check' : 'plus', 17));
}

function addMenu(anchor, show) {
  if (!S.me) return askLogin('Чтобы добавлять сериалы в свою картотеку, войдите через Telegram.');
  const it = findShowInMine(show);
  const opts = () => {
    const x = findShowInMine(show);
    return [
      ...ORDER.map((st) => ({ value: st, label: x ? STATUS[st] : '+ ' + STATUS[st], dot: st, sel: x?.status === st })),
      ...(x ? [{ value: '@edit', label: 'Открыть карточку', icon: 'edit' }, { value: '@del', label: 'Убрать из картотеки', icon: 'trash' }] : []),
    ];
  };
  openMenu(anchor, opts, (v) => {
    const x = findShowInMine(show);
    if (v === '@edit') return openEdit(x.id);
    if (v === '@del') { deleteItem(x.id); toast('Убрано: ' + x.title); return; }
    if (x) setStatus(x.id, v); else addShow(show, v);
  });
  return it;
}

function showCard(show, ribbon, note) {
  const add = el('button', { type: 'button', onclick: (e) => { e.stopPropagation(); addMenu(e.currentTarget, show); } });
  paintAdd(add, show);
  return el('article', { class: 'scard', 'data-tmdb': show.id, onclick: () => { location.hash = '#/show/' + show.id; } },
    el('div', { class: 'sposter' },
      show.posterUrl ? el('img', { src: small(show.posterUrl), alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }) : null,
      el('span', { class: 'srate' }, icon('star', 11), show.rating > 0 ? show.rating.toFixed(1) : '—'),
      add,
      show.overview ? el('div', { class: 'sover' }, el('span', {}, show.overview)) : null,
      ribbon ? el('span', { class: 'ribbon' }, ribbon) : null),
    el('div', { class: 'sbody' },
      el('div', { class: 'stitle', title: show.title }, show.title),
      el('div', { class: 'smeta' }, show.year || '—', show.seasons > 0 ? el('span', { class: 'ssn' }, '· ' + seasonsLabel(show.seasons)) : null),
      note ? el('div', { class: 'snote', title: note }, note) : el('div', { class: 'sgen', title: show.genres }, show.genres)));
}

async function viewCatalog(node, colId) {
  node.replaceChildren(el('div', { class: 'spin' }));
  try { await loadCatalog(); } catch (e) {
    node.replaceChildren(emptyState('grid', 'Каталог не загрузился', e.message, el('button', { onclick: rerender }, 'Повторить')));
    return {};
  }
  const col = S.cols.find((c) => c.id === (colId || 'all'));
  if (!col) { location.hash = '#/catalog/all'; return {}; }
  const st = S.cat;
  if (st.col !== col.id) Object.assign(st, { col: col.id, q: '', genres: [], countries: [], sort: 'popularity' });

  const genres = S.catalog.genres.filter((g) => col.shows.some((s) => s.genreIds.includes(g.id)));
  const countries = [...new Set(col.shows.flatMap((s) => s.countries))]
    .map((c) => ({ code: c, name: COUNTRY[c] || c })).sort((a, b) => a.name.localeCompare(b.name, 'ru'));
  const shown = el('b'), mineN = el('b');
  const bar = el('div', { class: 'bar' });
  const results = el('div');
  node.replaceChildren(
    topBar(col.label, ['TITLES: ', el('b', {}, col.shows.length), ' // SHOWN: ', shown, ' // IN MY DB: ', mineN, ' // SRC: ', el('b', {}, 'TMDB'), ' ' + (S.catalog.generatedAt || '')],
      searchBox(st.q, 'Поиск по названию…  ( / )', (v) => { st.q = v; renderResults(); })),
    bar, results);

  function paintBar() {
    const has = st.genres.length || st.countries.length || st.hideMine;
    bar.replaceChildren(
      dropdown('Жанры', { count: st.genres.length, multi: true,
        opts: () => genres.map((g) => ({ value: g.id, label: g.name, sel: st.genres.includes(g.id) })),
        onPick: (v) => { st.genres = st.genres.includes(v) ? st.genres.filter((x) => x !== v) : [...st.genres, v]; renderResults(); paintBar(); } }),
      dropdown('Страна', { count: st.countries.length, multi: true,
        opts: () => countries.map((c) => ({ value: c.code, label: c.name, sel: st.countries.includes(c.code) })),
        onPick: (v) => { st.countries = st.countries.includes(v) ? st.countries.filter((x) => x !== v) : [...st.countries, v]; renderResults(); paintBar(); } }),
      el('button', { class: 'chip' + (st.hideMine ? ' on' : ''), onclick: () => { st.hideMine = !st.hideMine; renderResults(); paintBar(); } }, 'Скрыть мои'),
      has ? el('button', { class: 'ghost', onclick: () => { st.genres = []; st.countries = []; st.hideMine = false; renderResults(); paintBar(); } }, icon('x', 13), 'Сбросить') : null,
      el('span', { class: 'sp' }),
      dropdown(CAT_SORT[st.sort], { iconName: 'sort', opts: () => Object.entries(CAT_SORT).map(([v, l]) => ({ value: v, label: l, sel: v === st.sort })), onPick: (v) => { st.sort = v; paintBar(); renderResults(); } }));
  }

  let io = null;
  function renderResults() {
    io?.disconnect();
    const q = norm(st.q);
    let list = col.shows.filter((s) => (!q || norm(s.title).includes(q))
      && (!st.genres.length || st.genres.every((g) => s.genreIds.includes(g)))
      && (!st.countries.length || s.countries.some((c) => st.countries.includes(c)))
      && (!st.hideMine || !findShowInMine(s)));
    list = [...list].sort({
      rating: (a, b) => b.rating - a.rating,
      date: (a, b) => (b.firstAirDate || '').localeCompare(a.firstAirDate || ''),
      popularity: (a, b) => b.popularity - a.popularity,
    }[st.sort]);
    shown.textContent = list.length;
    mineN.textContent = col.shows.filter((s) => findShowInMine(s)).length;
    if (!list.length) { results.replaceChildren(emptyState('search', 'Ничего не найдено', 'Измените фильтры или запрос.')); return; }
    // Поиск — плоской сеткой, без разбивки на годы
    const groups = q ? [{ year: 'q', debut: list, returns: [] }] : groupByYear(list);
    results.replaceChildren();
    let gi = 0;
    const sentinel = el('div', { class: 'more' });
    const more = () => {
      let n = 0;
      while (gi < groups.length && n < 120) {
        const g = groups[gi++];
        n += g.debut.length + g.returns.length;
        results.insertBefore(el('section', { class: 'year' },
          g.year === 'q' ? null : el('div', { class: 'year-h' }, el('h3', {}, g.year ?? 'Без даты'), el('span', { class: 'hud' }, g.debut.length + ' ' + plural(g.debut.length, 'премьера', 'премьеры', 'премьер')), el('span', { class: 'rule' })),
          g.debut.length ? el('div', { class: 'grid-cat' }, ...g.debut.map((s) => showCard(s))) : null,
          g.returns.length ? [
            el('div', { class: 'sub-h hud' }, el('span', { class: 'hazard', style: 'width:40px' }), 'Новые сезоны в ' + g.year, el('span', { class: 'rule' })),
            el('div', { class: 'grid-cat' }, ...g.returns.map((r) => showCard(r.show, 'Сезон ' + r.season))),
          ] : null), sentinel);
      }
      if (gi >= groups.length) { sentinel.remove(); io?.disconnect(); }
    };
    results.append(sentinel);
    more();
    if (gi < groups.length) {
      io = new IntersectionObserver((en) => { if (en.some((e) => e.isIntersecting)) more(); }, { rootMargin: '1200px' });
      io.observe(sentinel);
    }
  }

  paintBar();
  renderResults();
  return {
    keep: true,
    update() {
      if (st.hideMine) return renderResults();
      for (const card of results.querySelectorAll('.scard')) {
        const show = S.shows.get(Number(card.dataset.tmdb));
        if (show) paintAdd(card.querySelector('.sadd'), show);
      }
      mineN.textContent = col.shows.filter((s) => findShowInMine(s)).length;
    },
  };
}

/* ---------- Страница сериала ---------- */

async function viewShow(node, id) {
  node.replaceChildren(el('div', { class: 'spin' }));
  try { await loadCatalog(); } catch (e) { node.replaceChildren(emptyState('grid', 'Каталог не загрузился', e.message)); return {}; }
  const show = S.shows.get(Number(id));
  if (!show) { node.replaceChildren(emptyState('search', 'Сериал не найден', 'Возможно, его убрали из каталога.', el('a', { class: 'btn', href: '#/catalog/all' }, 'В каталог'))); return {}; }
  document.title = show.title + ' — Картотека';
  const countries = show.countries.map((c) => COUNTRY[c] || c).join(', ');
  const stat = (k, v, acc) => (v ? el('div', { class: 'stat' }, el('span', { class: 'hud' }, k), el('b', { class: acc ? 'acc' : '' }, v)) : null);
  const actions = el('div', { class: 'actions' });
  const back = () => (history.length > 1 ? history.back() : (location.hash = '#/catalog/all'));

  function paintActions() {
    const it = findShowInMine(show);
    actions.replaceChildren(
      ...(it
        ? [statusBtn(it),
          it.kind !== 'movie' ? el('span', { class: 'ep' }, `S${pad(it.season)} · E${pad(it.episode)}`) : null,
          it.kind !== 'movie' ? el('button', { class: 'sq', title: 'Следующая серия', onclick: () => bump(it.id, 1) }, icon('plus', 14)) : null,
          el('button', { onclick: () => openEdit(it.id) }, icon('edit', 14), 'Карточка'),
          el('a', { class: 'btn ghost', href: '#/' }, icon('folder', 14), 'Моя картотека')]
        : [el('button', { class: 'primary', onclick: () => addShow(show, 'planned') }, icon('plus', 15), 'Буду смотреть'),
          el('button', { onclick: () => addShow(show, 'watching') }, icon('play', 13), 'Смотрю'),
          el('button', { onclick: () => addShow(show, 'done') }, icon('check', 14), 'Уже посмотрел')]),
      el('span', { class: 'sp' }),
      show.imdbId ? el('a', { class: 'btn ghost', href: imdbUrl(show.imdbId), target: '_blank', rel: 'noopener' }, 'IMDb', icon('external', 13)) : null,
      el('a', { class: 'btn ghost', href: tmdbUrl(show.id), target: '_blank', rel: 'noopener' }, 'TMDB', icon('external', 13)));
  }
  paintActions();

  const trailers = show.trailers || [];
  const player = el('div', { class: 'player' });
  const trBtns = el('div', { class: 'trailers' });
  const playTrailer = (t, autoplay) => {
    player.replaceChildren(autoplay
      ? el('iframe', { src: `https://www.youtube-nocookie.com/embed/${t.key}?autoplay=1&rel=0`, title: t.name, allow: 'autoplay; encrypted-media; picture-in-picture; fullscreen', allowfullscreen: true })
      : el('div', { class: 'cover', style: `background-image:url(https://i.ytimg.com/vi/${t.key}/hqdefault.jpg)`, onclick: () => playTrailer(t, true) },
        el('button', { class: 'primary' }, icon('play', 14), 'Смотреть трейлер')));
    trBtns.replaceChildren(...(trailers.length > 1 ? trailers.map((x) => el('button', { class: 'chip' + (x === t ? ' on' : ''), onclick: () => playTrailer(x, true) }, icon('play', 11), x.name.length > 42 ? x.name.slice(0, 42) + '…' : x.name)) : []));
  };
  if (trailers.length) playTrailer(trailers[0], false);
  const section = (title, ...c) => el('section', { class: 'section' }, el('div', { class: 'section-h' }, el('span', { class: 'hazard', style: 'width:34px' }), el('h3', {}, title), el('span', { class: 'rule' })), ...c);

  // Создатели, режиссёры, сценаристы одним списком: человек с несколькими ролями — одна карточка
  const crewMap = new Map();
  for (const role of ['creator', 'director', 'writer']) {
    for (const p of show[ROLE_FIELD[role]] || []) {
      const key = p.id || p.name;
      const x = crewMap.get(key) || crewMap.set(key, { ...p, roles: [], eps: 0 }).get(key);
      x.roles.push(role);
      x.eps = Math.max(x.eps, p.eps || 0);
    }
  }
  const crew = [...crewMap.values()].map((p) => ({ ...p, jobs: p.roles.map((r) => ROLE[r]).join(', ') + (p.eps ? ` · ${p.eps} ${plural(p.eps, 'серия', 'серии', 'серий')}` : '') }));

  node.replaceChildren(
    el('div', { class: 'hero' },
      show.backdropUrl ? el('img', { src: show.backdropUrl, alt: '', referrerpolicy: 'no-referrer' }) : null,
      el('button', { class: 'back', onclick: back }, icon('back', 15), 'Назад')),
    el('div', { class: 'show-head' },
      el('div', { class: 'show-poster' }, show.posterUrl ? el('img', { src: show.posterUrl, alt: show.title, referrerpolicy: 'no-referrer' }) : null),
      el('div', { class: 'show-t' },
        el('div', { class: 'hud' }, 'TMDB-ID: ', el('b', {}, show.id), show.imdbId ? ' // IMDB: ' + show.imdbId : ''),
        el('h2', {}, show.title),
        show.tagline ? el('div', { class: 'tagline' }, '«' + show.tagline + '»') : null,
        el('div', { class: 'stats' },
          stat('Рейтинг', show.rating > 0 ? show.rating.toFixed(1) + (show.voteCount ? ` (${show.voteCount})` : '') : '—', true),
          stat('Год', show.year), stat('Сезоны', show.seasons ? String(show.seasons) : ''), stat('Серии', show.episodes ? String(show.episodes) : ''),
          stat('Статус', show.status), stat('Страна', countries)))),
    actions,
    showGenres(show).length ? el('div', { class: 'tags' }, ...showGenres(show).map((g) => el('span', { class: 'tag' }, g))) : null,
    section('Описание', el('p', { class: 'overview' }, show.overview || 'Описания нет.')),
    trailers.length ? section('Трейлер', player, trBtns) : null,
    (show.images || []).length ? section('Кадры', el('div', { class: 'frames' }, ...show.images.map((src) =>
      el('a', { href: src.replace('/w780/', '/original/'), target: '_blank', rel: 'noopener' }, el('img', { src, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }))))) : null,
    crew.length ? section('Создатели и съёмочная группа', el('div', { class: 'cast' }, ...crew.map((p) => personCard(p, p.jobs)))) : null,
    (show.cast || []).length ? section('В ролях', el('div', { class: 'cast' }, ...show.cast.map((c) => personCard(c, charName(c.character))))) : null);
  return { update: paintActions, leave: () => { document.title = 'Картотека — сериалы и фильмы'; } };
}

// Карточка человека на странице сериала: ведёт на его страницу со всеми проектами каталога
function personCard(p, sub) {
  const person = p.id ? peopleIndex().get(p.id) : null;
  const more = person ? person.credits.size - 1 : 0;
  return el(person ? 'a' : 'div', { class: 'person-c' + (person ? ' link' : ''), href: person ? '#/name/' + p.id : undefined, title: person ? 'Все проекты: ' + p.name : undefined },
    el('div', { class: 'ph' },
      p.photoUrl ? el('img', { src: p.photoUrl, alt: p.name, loading: 'lazy', referrerpolicy: 'no-referrer' }) : icon('user', 26),
      more > 0 ? el('span', { class: 'more-n' }, '+' + more) : null),
    el('b', {}, p.name), sub ? el('span', {}, sub) : null);
}

/* ---------- Страница человека: все его проекты в каталоге, по жанрам ---------- */

async function viewName(node, id) {
  node.replaceChildren(el('div', { class: 'spin' }));
  try { await loadCatalog(); } catch (e) { node.replaceChildren(emptyState('grid', 'Каталог не загрузился', e.message)); return {}; }
  const person = peopleIndex().get(Number(id));
  if (!person) { node.replaceChildren(emptyState('user', 'Человек не найден', 'В каталоге нет его проектов.', el('a', { class: 'btn', href: '#/catalog/all' }, 'В каталог'))); return {}; }
  document.title = person.name + ' — Картотека';
  const credits = [...person.credits.values()];
  const roleN = (r) => credits.filter((c) => c.roles.includes(r)).length;
  const roles = Object.keys(ROLE).filter((r) => roleN(r));
  const genreName = new Map(S.catalog.genres.map((g) => [g.id, g.name]));
  const st = { role: 'all', genre: 0 };
  const back = () => (history.length > 1 ? history.back() : (location.hash = '#/catalog/all'));
  const bar = el('div', { class: 'bar' });
  const results = el('div');

  // Слова про род занятий: «Актёр · Режиссёр», чтобы сразу было видно, кто это
  const who = roles.map((r) => ({ cast: 'Актёр', creator: 'Создатель', director: 'Режиссёр', writer: 'Сценарист' }[r])).join(' · ');
  const best = credits.filter((c) => c.show.rating > 0).sort((a, b) => b.show.rating - a.show.rating)[0];
  const inMine = credits.filter((c) => findShowInMine(c.show)).length;

  node.replaceChildren(
    el('header', { class: 'top name-top' },
      el('button', { onclick: back }, icon('back', 14), 'Назад'),
      el('div', { class: 'name-ph' }, person.photoUrl ? el('img', { src: person.photoUrl.replace('/w185/', '/w342/'), alt: '', referrerpolicy: 'no-referrer' }) : icon('user', 40)),
      el('div', { class: 'top-t' },
        el('div', { class: 'hud' }, who.toUpperCase()),
        el('h2', {}, person.name),
        el('div', { class: 'hud' }, 'ПРОЕКТОВ ', el('b', {}, credits.length),
          best ? [' // ЛУЧШИЙ ', el('b', {}, best.show.title + ' ' + best.show.rating.toFixed(1))] : null,
          ' // В МОЕЙ КАРТОТЕКЕ ', el('b', { class: 'mine-n' }, inMine))),
      el('a', { class: 'btn ghost', href: `https://www.themoviedb.org/person/${person.id}`, target: '_blank', rel: 'noopener' }, 'TMDB', icon('external', 13))),
    bar, results);

  function paintBar() {
    const byRole = credits.filter((c) => st.role === 'all' || c.roles.includes(st.role));
    const gcount = new Map();
    for (const c of byRole) for (const g of c.show.genreIds) gcount.set(g, (gcount.get(g) || 0) + 1);
    if (st.genre && !gcount.has(st.genre)) st.genre = 0;
    bar.replaceChildren(
      roles.length > 1 ? el('div', { class: 'chips' },
        el('button', { class: 'chip' + (st.role === 'all' ? ' on' : ''), onclick: () => { st.role = 'all'; paintBar(); render(); } }, 'Все', el('b', {}, ' ' + credits.length)),
        ...roles.map((r) => el('button', { class: 'chip' + (st.role === r ? ' on' : ''), onclick: () => { st.role = r; paintBar(); render(); } }, ROLE[r], el('b', {}, ' ' + roleN(r))))) : null,
      el('div', { class: 'chips' },
        el('button', { class: 'chip' + (!st.genre ? ' on' : ''), onclick: () => { st.genre = 0; paintBar(); render(); } }, 'Все жанры'),
        ...[...gcount].sort((a, b) => b[1] - a[1]).map(([g, n]) =>
          el('button', { class: 'chip' + (st.genre === g ? ' on' : ''), onclick: () => { st.genre = g; paintBar(); render(); } }, genreName.get(g) || '—', el('b', {}, ' ' + n)))));
  }

  // Разделы по жанрам: сериал попадает в раздел своего главного (первого) жанра, а при выбранном жанре — одним списком
  function render() {
    const list = credits
      .filter((c) => (st.role === 'all' || c.roles.includes(st.role)) && (!st.genre || c.show.genreIds.includes(st.genre)))
      .sort((a, b) => (b.show.firstAirDate || '').localeCompare(a.show.firstAirDate || ''));
    const card = (c) => showCard(c.show, null, creditLabel(c));
    if (st.genre) {
      results.replaceChildren(el('div', { class: 'grid-cat' }, ...list.map(card)));
      return;
    }
    const groups = new Map();
    for (const c of list) {
      const g = c.show.genreIds[0] || 0;
      (groups.get(g) || groups.set(g, []).get(g)).push(c);
    }
    results.replaceChildren(...[...groups].sort((a, b) => b[1].length - a[1].length).map(([g, cs]) =>
      el('section', { class: 'year' },
        el('div', { class: 'year-h' }, el('h3', {}, cap(genreName.get(g) || 'Без жанра')), el('span', { class: 'hud' }, cs.length + ' ' + plural(cs.length, 'проект', 'проекта', 'проектов')), el('span', { class: 'rule' })),
        el('div', { class: 'grid-cat' }, ...cs.map(card)))));
  }

  paintBar();
  render();
  return {
    keep: true,
    update() {
      document.title = person.name + ' — Картотека';
      for (const cardEl of results.querySelectorAll('.scard')) {
        const show = S.shows.get(Number(cardEl.dataset.tmdb));
        if (show) paintAdd(cardEl.querySelector('.sadd'), show);
      }
      const n = node.querySelector('.mine-n');
      if (n) n.textContent = credits.filter((c) => findShowInMine(c.show)).length;
    },
    leave: () => { document.title = 'Картотека — сериалы и фильмы'; },
  };
}

/* ---------- Добавить по ссылке (парсер на сервере) ---------- */

function trimUrl(u) {
  for (;;) {
    const t = u.replace(/[,.;:!?'"»]+$/, '');
    if (t.endsWith(')') && (t.match(/\(/g) || []).length < (t.match(/\)/g) || []).length) { u = t.slice(0, -1); continue; }
    return t;
  }
}
const extractUrls = (text) => [...new Set((String(text).match(/https?:\/\/[^\s<>"'«»]+/gi) || []).map(trimUrl))];

function viewLinks(node) {
  if (!S.me) return loginGate(node, 'Добавить по ссылке', 'Войдите через Telegram, чтобы добавлять сериалы и фильмы по ссылкам.');
  loadCatalog().catch(() => {});
  const P = S.parse;
  const ta = el('textarea', { placeholder: 'Вставьте ссылки на сериалы и фильмы — по одной в строке или прямо текстом.\nКинопоиск, IMDb, Википедия, онлайн-кинотеатры…', value: P.text, oninput: (e) => { P.text = e.currentTarget.value; } });
  const go = el('button', { class: 'primary', onclick: run }, icon('search', 15), 'Разобрать');
  const list = el('div', { class: 'parse-list' });
  node.replaceChildren(
    topBar('Добавить по ссылке', ['PARSER // ', el('b', {}, 'SERVER'), ' // MAX: 10 LINKS']),
    el('div', { class: 'parse-box glass' }, ta,
      el('div', { class: 'foot', style: 'display:flex;gap:8px;flex-wrap:wrap;align-items:center' }, go,
        el('button', { onclick: () => openEdit(null) }, icon('edit', 14), 'Заполнить вручную'),
        el('span', { class: 'sp' }),
        el('span', { class: 'hud' }, 'Сайты с защитой от ботов (rezka, kinogo) сервер не откроет — для них есть расширение')),
    ),
    list);
  ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) run(); });

  async function run() {
    const urls = extractUrls(P.text).slice(0, 10);
    if (!urls.length) { toast('Ссылок не нашлось'); ta.focus(); return; }
    P.rows = urls.map((url) => ({ url, state: 'loading' }));
    paint();
    go.disabled = true;
    await Promise.all(P.rows.map(async (r) => {
      try {
        const d = await api('/parse?url=' + encodeURIComponent(r.url));
        r.data = d.data; r.state = 'ok';
        r.kind = d.data.kind === 'movie' ? 'movie' : 'series';
        r.status = 'planned';
        r.title = d.data.title; r.year = d.data.year || '';
      } catch (e) { r.state = 'error'; r.error = e.message; }
      paint();
    }));
    go.disabled = false;
  }

  function paint() {
    list.replaceChildren(...P.rows.map(row));
  }

  function row(r) {
    if (r.state === 'loading') return el('div', { class: 'pr glass' }, el('div', { class: 'spin sm' }), el('div', { class: 'src' }, r.url));
    if (r.state === 'error') return el('div', { class: 'pr glass' }, el('div', { class: 'fields' }, el('div', { class: 'src' }, r.url), el('div', { class: 'err' }, r.error),
      el('div', { class: 'foot', style: 'display:flex;gap:8px' }, el('button', { onclick: () => openEdit(null, { url: r.url }) }, icon('edit', 14), 'Заполнить вручную'))));
    const d = r.data;
    const cat = catalogMatch(r.title, r.year);
    const poster = d.poster || cat?.posterUrl || '';
    const draft = {
      title: r.title.trim(), kind: r.kind, year: Number(r.year) || null, url: d.url,
      links: [...new Set([r.url !== d.url ? r.url : null, cat ? tmdbUrl(cat.id) : null].filter(Boolean))],
    };
    const dup = r.done ? null : findItemMatch(draft);
    const title = el('input', { value: r.title, oninput: (e) => { r.title = e.currentTarget.value; }, onchange: paint });
    const year = el('input', { type: 'number', value: r.year, placeholder: 'Год', onchange: (e) => { r.year = e.currentTarget.value; paint(); } });
    const seg = el('div', { class: 'seg' }, ...[['series', 'Сериал'], ['movie', 'Фильм']].map(([k, l]) =>
      el('button', { class: r.kind === k ? 'on' : '', onclick: () => { r.kind = k; paint(); } }, l)));
    const stBtn = el('button', { class: `badge st-${r.status}`, onclick: (e) => openMenu(e.currentTarget, statusOpts(r.status), (v) => { r.status = v; paint(); }) }, STATUS[r.status], icon('chevron', 12));
    const add = () => {
      const now = Date.now();
      const it = {
        id: uid(), createdAt: now, updatedAt: now, title: r.title.trim() || d.title, kind: r.kind, status: r.status, rating: null,
        season: r.kind === 'movie' ? 0 : 1, episode: 0, year: Number(r.year) || Number(cat?.year) || null,
        tags: (d.tags && d.tags.length ? d.tags : cat ? showGenres(cat) : []).slice(0, 8), url: d.url, links: draft.links,
        poster, description: d.description || cat?.overview || '', notes: '',
      };
      saveItem(it);
      r.done = it.id;
      paint();
      toast('Добавлено: ' + it.title);
    };
    const attach = () => {
      patch(dup.id, (x) => {
        for (const u of [d.url, ...draft.links]) if (u && u !== x.url && !x.links.includes(u)) x.links.push(u);
        if (!x.poster && poster) x.poster = poster;
        if (!x.description && d.description) x.description = d.description;
        if (!x.year && draft.year) x.year = draft.year;
        if (!(x.tags || []).length && d.tags?.length) x.tags = d.tags.slice(0, 8);
      });
      r.done = dup.id;
      paint();
      toast('Ссылка добавлена к «' + dup.title + '»');
    };
    return el('div', { class: 'pr glass' + (r.done ? ' done' : '') },
      el('div', { class: 'poster' }, poster ? el('img', { src: poster, alt: '', referrerpolicy: 'no-referrer' }) : (r.title || '?').charAt(0).toUpperCase()),
      el('div', { class: 'fields' },
        el('a', { class: 'src', href: r.url, target: '_blank', rel: 'noopener' }, r.url),
        el('div', { class: 'two' }, title, seg, year),
        d.description ? el('div', { class: 'desc' }, d.description) : null,
        cat ? el('div', { class: 'hint' }, icon('grid', 14), 'Есть в каталоге:', el('a', { href: '#/show/' + cat.id }, el('b', {}, `${cat.title} (${cat.year})`))) : null,
        dup ? el('div', { class: 'hint' }, icon('folder', 14), 'Уже в картотеке:', el('b', {}, dup.title),
          el('button', { class: 'primary', onclick: attach }, icon('link', 13), 'Добавить ссылку к ней'),
          el('button', { onclick: add }, 'Всё равно новая карточка')) : null,
        el('div', { class: 'foot', style: 'display:flex;gap:8px;align-items:center;flex-wrap:wrap' },
          r.done
            ? [el('span', { class: 'hud' }, el('b', {}, 'ГОТОВО'), ' // В КАРТОТЕКЕ'), el('button', { onclick: () => openEdit(r.done) }, icon('edit', 14), 'Открыть карточку')]
            : dup ? null : [stBtn, el('button', { class: 'primary', onclick: add }, icon('plus', 15), 'В картотеку')])));
  }

  if (P.rows.length) paint();
  return { keep: true, update: () => { if (P.rows.length && !list.contains(document.activeElement)) paint(); } };
}

/* ---------- Подборки людей ---------- */

async function viewPeople(node, pid) {
  if (pid) return viewPerson(node, pid);
  node.replaceChildren(topBar('Подборки людей', ['OPEN CATALOGS // ', el('b', {}, '…')]), el('div', { class: 'spin' }));
  let people;
  try { people = (await api('/people')).people || []; } catch (e) {
    node.replaceChildren(topBar('Подборки людей', []), emptyState('users', 'Не загрузилось', e.message, el('button', { onclick: rerender }, 'Повторить')));
    return {};
  }
  const mine = S.me?.public ? S.me.publicId : '';
  const hint = S.me && !S.me.public
    ? el('div', { class: 'acct glass', style: 'margin-bottom:16px;flex-direction:row;align-items:center;flex-wrap:wrap' },
      el('span', { style: 'flex:1;min-width:220px;color:var(--muted)' }, 'Ваша картотека скрыта. Откройте её — и она появится здесь для других (заметки остаются личными).'),
      el('button', { class: 'primary', onclick: () => $('#account .sw')?.click() }, icon('users', 14), 'Открыть мою'))
    : null;
  node.replaceChildren(
    topBar('Подборки людей', ['OPEN CATALOGS // ', el('b', {}, people.length)]),
    hint,
    people.length
      ? el('div', { class: 'grid-people' }, ...people.map((p) => el('div', { class: 'pcard glass', onclick: () => { location.hash = '#/people/' + p.id; } },
        el('div', { class: 'p-top' }, avatar(p),
          el('div', { style: 'min-width:0;flex:1' },
            el('div', { class: 'p-name' }, p.name, p.id === mine ? el('span', { class: 'you' }, 'ВЫ') : null),
            el('div', { class: 'hud' }, 'ВСЕГО ', el('b', {}, p.total), ' // СМОТРИТ ', el('b', {}, p.watching), ' // ГОТОВО ', el('b', {}, p.done))),
          icon('chevron', 18)),
        el('div', { class: 'strip' }, ...[0, 1, 2, 3].map((i) => el('div', {}, p.posters[i] ? el('img', { src: p.posters[i], alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }) : null))))))
      : emptyState('users', 'Пока никого', 'Открытых картотек ещё нет. Откройте свою — станете первым.'));
  return {};
}

async function viewPerson(node, pid) {
  node.replaceChildren(el('div', { class: 'spin' }));
  let data;
  try { data = await api('/people/' + encodeURIComponent(pid)); } catch (e) {
    node.replaceChildren(emptyState('users', 'Картотека недоступна', e.message, el('a', { class: 'btn', href: '#/people' }, icon('back', 14), 'Все подборки')));
    return {};
  }
  const { person, items } = data;
  let filter = 'all';
  const bar = el('div', { class: 'bar' });
  const list = el('ul', { class: 'grid-mine' });
  node.replaceChildren(
    el('header', { class: 'top' },
      el('a', { class: 'btn', href: '#/people' }, icon('back', 14), 'Подборки'),
      avatar(person, 'ava big'),
      el('div', { class: 'top-t' }, el('h2', {}, person.name), el('div', { class: 'hud' }, 'CATALOG // ', el('b', {}, items.length), ' ' + plural(items.length, 'карточка', 'карточки', 'карточек')))),
    bar, list);

  function take(it) {
    if (!S.me) return askLogin('Войдите, чтобы забрать сериал к себе в картотеку.');
    const now = Date.now();
    const { notes, ...rest } = it;
    saveItem({ ...rest, id: uid(), status: 'planned', rating: null, season: it.kind === 'movie' ? 0 : 1, episode: 0, notes: '', createdAt: now, updatedAt: now });
    toast('Добавлено к вам: ' + it.title);
  }
  function update() {
    bar.replaceChildren(el('div', { class: 'chips' },
      el('button', { class: 'chip' + (filter === 'all' ? ' on' : ''), onclick: () => { filter = 'all'; update(); } }, 'Все', el('b', {}, ' ' + items.length)),
      ...ORDER.filter((s) => items.some((i) => i.status === s)).map((s) =>
        el('button', { class: 'chip' + (filter === s ? ' on' : ''), onclick: () => { filter = s; update(); } }, STATUS[s], el('b', {}, ' ' + items.filter((i) => i.status === s).length)))));
    list.replaceChildren(...items.filter((i) => filter === 'all' || i.status === filter).map((it) => {
      const card = mineCard(it, true);
      const have = S.me ? findItemMatch(it) : null;
      card.querySelector('.take-slot').replaceWith(have
        ? el('button', { disabled: true, title: 'Уже есть: ' + have.title }, icon('check', 14), 'Уже есть')
        : el('button', { class: 'primary', onclick: () => take(it) }, icon('plus', 14), 'Себе'));
      return card;
    }));
  }
  update();
  return { keep: true, update };
}

/* ---------- Установка расширения ---------- */

// Расширение ставится из архива («Загрузить распакованное»); браузер определяем, чтобы показать нужный адрес страницы расширений
function browserInfo() {
  const ua = navigator.userAgent;
  const mobile = /Android|iPhone|iPad|Mobile/i.test(ua);
  if (/YaBrowser\//.test(ua)) return { name: 'Яндекс Браузер', page: 'browser://extensions', ok: !mobile };
  if (/OPR\//.test(ua)) return { name: 'Opera', page: 'opera://extensions', ok: !mobile };
  if (/Edg\//.test(ua)) return { name: 'Microsoft Edge', page: 'edge://extensions', ok: !mobile, devMode: 'Режим разработчика (слева внизу)' };
  if (/Firefox\//.test(ua)) return { name: 'Firefox', ok: false };
  if (/Chrome\//.test(ua)) return { name: 'Chrome', page: 'chrome://extensions', ok: !mobile };
  return { name: /Safari\//.test(ua) ? 'Safari' : 'этот браузер', ok: false };
}

async function viewInstall(node) {
  const b = browserInfo();
  const page = b.page || 'chrome://extensions';
  let info = null;
  try { info = await fetch('download/extension.json', { cache: 'no-store' }).then((r) => r.ok ? r.json() : null); } catch {}
  const file = info?.file || 'download/kartoteka-extension.zip';
  const size = info?.size ? ` · ${Math.max(1, Math.round(info.size / 1024))} КБ` : '';

  const copyBtn = el('button', { class: 'ghost', onclick: async () => {
    try { await navigator.clipboard.writeText(page); toast('Скопировано: ' + page); }
    catch { toast('Скопируйте адрес вручную: ' + page); }
  } }, icon('copy', 14), 'Копировать');

  const step = (n, title, ...body) => el('li', { class: 'ist glass' },
    el('div', { class: 'ist-n' }, String(n).padStart(2, '0')),
    el('div', { class: 'ist-b' }, el('b', {}, title), ...body));

  const warn = !b.ok
    ? el('div', { class: 'inotice' }, icon('x', 16),
      el('span', {}, b.name === 'Firefox' || b.name === 'Safari'
        ? `${b.name} не подходит: расширение работает в Chrome, Edge, Яндекс Браузере и Opera на компьютере.`
        : 'На телефоне расширения не ставятся. Откройте эту страницу на компьютере — или пользуйтесь веб-версией и ботом в Telegram.'))
    : null;

  node.replaceChildren(
    topBar('Расширение для браузера', ['VERSION // ', el('b', {}, info?.version || '—'), ' // ', el('b', {}, b.ok ? b.name.toUpperCase() : 'НЕ ПОДДЕРЖИВАЕТСЯ')]),
    el('div', { class: 'install' },
      el('div', { class: 'ihero glass' },
        el('img', { src: 'assets/icon128.png', alt: '', width: 72, height: 72 }),
        el('div', { class: 'ihero-t' },
          el('b', {}, 'Картотека — кнопка в браузере'),
          el('p', {}, 'Открыли сериал на любом сайте — нажали значок, и он в картотеке: название, постер, сезон и серия. Отметки серий, оценки и заметки синхронизируются с этой веб-версией и ботом.')),
        el('a', { class: 'btn primary big', href: file, download: 'kartoteka-extension.zip' }, icon('download', 16), 'Скачать', el('span', { class: 'sz' }, size))),
      warn,
      el('ol', { class: 'isteps' },
        step(1, 'Распакуйте архив',
          el('p', {}, 'Нажмите «Скачать», откройте архив и перенесите папку ', el('code', {}, 'kartoteka'), ' в постоянное место, например в «Документы». Не удаляйте её потом — браузер берёт расширение из этой папки.')),
        step(2, 'Откройте страницу расширений',
          el('p', {}, 'Вставьте адрес в строку браузера и нажмите Enter (ссылкой такие страницы открыть нельзя — браузер не разрешает):'),
          el('div', { class: 'iaddr' }, el('code', {}, page), copyBtn),
          b.ok ? null : el('p', { class: 'dim' }, 'Edge — edge://extensions, Яндекс — browser://extensions, Opera — opera://extensions.')),
        step(3, 'Включите режим разработчика',
          el('p', {}, 'Переключатель «', b.devMode || 'Режим разработчика (справа вверху)', '». Это нужно, потому что расширение ставится не из магазина.')),
        step(4, 'Загрузите папку',
          el('p', {}, 'Нажмите «Загрузить распакованное расширение» и выберите папку ', el('code', {}, 'kartoteka'), ' — ту, где лежит manifest.json.')),
        step(5, 'Закрепите и войдите',
          el('p', {}, 'Нажмите значок пазла на панели браузера и закрепите «Картотеку сериалов». Откройте её и войдите через Telegram — подтянется всё, что уже есть в картотеке.'))),
      el('div', { class: 'imore glass' },
        el('b', {}, 'Обновление'),
        el('p', {}, 'Скачайте архив заново, замените содержимое папки ', el('code', {}, 'kartoteka'), ' и на странице расширений нажмите круглую стрелку «Обновить» у картотеки. Данные не пропадут — они хранятся в аккаунте.'),
        el('b', {}, 'Без расширения'),
        el('p', {}, 'Всё основное есть и здесь: ', el('a', { href: '#/' }, 'моя картотека'), ', ', el('a', { href: '#/catalog/all' }, 'каталог'), ' и ', el('a', { href: '#/links' }, 'добавление по ссылке'), '. Расширение удобнее тем, что читает открытую вкладку — даже на сайтах, которые не пускают сервер.'))));
  return {};
}

/* ---------- Запуск ---------- */

async function init() {
  $('#logo').append(icon('logo', 24));
  renderNav();
  renderAccount();
  const cfg = fetch(API + '/config').then((r) => r.json()).then((c) => { S.bot = c.bot || ''; }).catch(() => {});
  if (S.token) {
    try {
      S.me = (await api('/me')).user;
      await loadItems();
    } catch (e) { if (S.me) toast(e.message); }
  }
  await cfg;
  renderAccount();
  window.addEventListener('hashchange', () => { cur?.view?.leave?.(); route(); });
  await route();
  // Каталог нужен и для меню, и для подсказок — подгружаем в фоне
  setTimeout(() => loadCatalog().catch(() => {}), 300);
  // Вернулись на вкладку — подтягиваем правки с других устройств (расширение, бот)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && S.me && Date.now() - S.loadedAt > 30000) loadItems().catch(() => {});
  });
}

init();
