'use strict';

const STATUS = {
  watching: 'Смотрю',
  planned: 'Буду смотреть',
  done: 'Просмотрено',
  paused: 'На паузе',
  dropped: 'Брошено',
};
const KIND = { series: 'Сериал', movie: 'Фильм' };
const isExt = !!globalThis.chrome?.runtime?.id;

/* ---------- Хранилище ---------- */

// chrome.storage.local в расширении; localStorage / память — если открыть страницу просто в браузере (для проверки).
const memory = {};
const kv = {
  async get(key, def) {
    if (globalThis.chrome?.storage?.local) {
      const data = await chrome.storage.local.get(key);
      return data[key] ?? def;
    }
    try {
      const v = localStorage.getItem(key);
      return v === null ? def : JSON.parse(v);
    } catch {
      return key in memory ? JSON.parse(memory[key]) : def;
    }
  },
  async set(key, value) {
    if (globalThis.chrome?.storage?.local) {
      await chrome.storage.local.set({ [key]: value });
      return;
    }
    memory[key] = JSON.stringify(value);
    try { localStorage.setItem(key, memory[key]); } catch { /* только в памяти */ }
  },
};

/* ---------- Состояние ---------- */

const $ = (sel) => document.querySelector(sel);
const views = {
  list: $('#listView'),
  form: $('#formView'),
  parse: $('#parseView'),
  settings: $('#settingsView'),
  people: $('#peopleView'),
};
const listEl = $('#list');
const form = $('#form');

let items = [];          // локальная копия картотеки
let editingId = null;
let addSeparately = false; // пользователь решил добавить отдельной карточкой, несмотря на совпадение
let statusFilter = 'all';
let cloud = null;        // { url, token, mode: 'telegram'|'key', user } или null
// Изменения, ещё не отправленные в облако. Хранятся на диске, поэтому не теряются,
// если закрыть окно расширения или пропал интернет.
let pending = { upserts: {}, deletes: {} };

/* ---------- Утилиты ---------- */

function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

function toNum(v) {
  if (v === '' || v === null || v === undefined) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function el(tag, attrs = {}, ...children) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') node.className = v;
    else if (k.startsWith('on')) {
      const type = k.slice(2);
      if (!node._on) node._on = {};
      if (!node._on[type]) node.addEventListener(type, (e) => node._on[type]?.(e));
      node._on[type] = v;
    }
    else if (k === 'checked' || k === 'value') node[k] = v;
    else node.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    node.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return node;
}

function isSafeUrl(url) {
  try {
    const u = new URL(url);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

function normUrl(u) {
  try {
    const x = new URL(u);
    return (x.hostname.replace(/^www\./, '') + x.pathname.replace(/\/+$/, '')).toLowerCase();
  } catch {
    return '';
  }
}

let toastTimer;
function toast(text) {
  const t = $('#toast');
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2600);
}

// Уже загруженные постеры переиспользуем: при перерисовке списка картинка не создаётся заново
// и не мигает (браузер не декодирует её повторно)
const posterCache = new Map();
const failedPosters = new Set();
let postersUsed = new Set(); // картинки, уже занятые в текущей перерисовке списка
let reusePosters = true;     // false — когда карточка строится только для сравнения (morph)

function posterEl(it, cls = 'poster') {
  const letter = (it.title || '?').trim().charAt(0).toUpperCase() || '?';
  const box = el('div', { class: cls }, letter);
  const src = it.poster;
  if (src && isSafeUrl(src) && !failedPosters.has(src)) {
    const cacheable = cls === 'poster';
    let img = cacheable && reusePosters && posterCache.get(src);
    if (!img || postersUsed.has(img) || (img.parentNode && !listEl.contains(img))) {
      img = el('img', { src, alt: '', decoding: 'async', referrerpolicy: 'no-referrer' });
      img.addEventListener('error', () => {
        failedPosters.add(src);
        posterCache.delete(src);
        const b = img.parentNode;
        img.remove();
        if (b) b.textContent = b.dataset.letter || '?';
      });
      if (cacheable && reusePosters) posterCache.set(src, img);
    }
    if (cacheable) postersUsed.add(img);
    box.dataset.letter = letter;
    box.textContent = '';
    box.append(img);
  }
  return box;
}

/* ---------- Стеклянные выпадающие списки ---------- */

const glassSelects = [];

function enhanceSelect(sel) {
  const wrap = el('div', { class: 'gselect' });
  const label = el('span', { class: 'gselect-label' });
  const btn = el('button', { type: 'button', class: 'gselect-btn', 'aria-haspopup': 'listbox' },
    label, el('span', { class: 'chev' }, icon('chevron', 14)));
  const menu = el('div', { class: 'gselect-menu', role: 'listbox', hidden: true });

  sel.before(wrap);
  wrap.append(sel, btn, menu);
  sel.hidden = true;

  const choose = (value) => {
    if (sel.value !== value) {
      sel.value = value;
      sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    refresh();
  };
  const refresh = () => { label.textContent = sel.selectedOptions[0]?.textContent || ''; };
  const build = () => menu.replaceChildren(...[...sel.options].map((o) => el('div', {
    class: 'gselect-opt' + (o.selected ? ' sel' : ''),
    role: 'option',
    onclick: (e) => { e.stopPropagation(); choose(o.value); close(); btn.focus(); },
  }, o.textContent)));
  const open = () => { closeAllSelects(); build(); menu.hidden = false; wrap.classList.add('open'); };
  const close = () => { menu.hidden = true; wrap.classList.remove('open'); };

  btn.addEventListener('click', (e) => { e.stopPropagation(); menu.hidden ? open() : close(); });
  btn.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const i = sel.selectedIndex + (e.key === 'ArrowDown' ? 1 : -1);
      if (i >= 0 && i < sel.options.length) { choose(sel.options[i].value); if (!menu.hidden) build(); }
    } else if (e.key === 'Escape' && !menu.hidden) {
      e.stopPropagation(); close();
    }
  });

  glassSelects.push({ refresh, close });
  refresh();
}

function closeAllSelects() { glassSelects.forEach((s) => s.close()); }
function refreshSelects() { glassSelects.forEach((s) => s.refresh()); }
document.addEventListener('click', closeAllSelects);
document.querySelectorAll('select[data-glass]').forEach(enhanceSelect);

/* ---------- Изменения (локально + очередь в облако) ---------- */

async function persist() {
  await kv.set('series', items);
  if (cloud) await kv.set('pending', pending);
}

function queueUpsert(it) {
  if (!cloud) return;
  pending.upserts[it.id] = { ...it };
  delete pending.deletes[it.id];
}

function queueDelete(id) {
  if (!cloud) return;
  delete pending.upserts[id];
  pending.deletes[id] = Date.now();
}

async function saveItems(list) {
  const now = Date.now();
  for (const it of list) {
    it.updatedAt = now;
    const i = items.findIndex((x) => x.id === it.id);
    if (i >= 0) items[i] = it; else items.push(it);
    queueUpsert(it);
  }
  await persist();
  scheduleSync();
}

const saveItem = (it) => saveItems([it]);

async function removeItem(id) {
  items = items.filter((x) => x.id !== id);
  queueDelete(id);
  await persist();
  scheduleSync();
}

/* ---------- Облако (Cloudflare Worker + D1) ---------- */

let syncTimer = null;
let syncRunning = null;

function scheduleSync(delay = 400) {
  if (!cloud) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => sync(), delay);
}

/* ---------- Служебные подписи (HUD) ---------- */

let syncState = 'OFF';
function updateHud() {
  const el2 = document.getElementById('hudQty');
  if (!el2) return;
  const shown = listEl.children.length;
  el2.replaceChildren('QTY: ', el('b', {}, String(shown)), ' // SYNC: ',
    el('b', { class: syncState === 'ERR' ? 'bad' : '' }, cloud ? syncState : 'LOCAL'));
}

// Короткий стабильный номер карточки из её id: SR-001734 (сериал) / MV-… (фильм)
function hashNum(s) {
  let h = 2166136261;
  for (const ch of String(s)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}
const cardCode = (it) => (kindOf(it) === 'movie' ? 'MV' : 'SR') + '-' + String(hashNum(it.id) % 1000000).padStart(6, '0');

// Декоративный штрихкод из id карточки
function barcodeEl(seed, w = 74, h = 12) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
  svg.setAttribute('width', w); svg.setAttribute('height', h);
  svg.setAttribute('class', 'barcode'); svg.setAttribute('aria-hidden', 'true');
  let x = 0, n = hashNum(seed), out = '';
  while (x < w) {
    n = Math.imul(n ^ (n >>> 13), 1274126177) >>> 0;
    const bw = 1 + (n % 3), gap = 1 + ((n >>> 4) % 2);
    if (x + bw > w) break;
    out += `<rect x="${x}" y="0" width="${bw}" height="${h}" fill="currentColor"/>`;
    x += bw + gap;
  }
  svg.innerHTML = out;
  return svg;
}

function setCloudStatus(state, text) {
  const s = $('#cloudStatus');
  s.hidden = !cloud;
  s.className = 'icon-btn cloud ' + state;
  syncState = { ok: 'OK', busy: '…', err: 'ERR', off: 'OFF' }[state] || 'OFF';
  updateHud();
  const mark = { ok: 'check', err: 'alert' }[state];
  s.replaceChildren(state === 'busy' ? el('span', { class: 'spinner' }) : icon('cloud', 17),
    mark ? el('span', { class: 'cloud-mark' }, icon(mark, 10)) : '');
  s.title = text;
}

async function api(path, options = {}, conf = cloud) {
  const res = await fetch(conf.url.replace(/\/+$/, '') + path, {
    ...options,
    headers: {
      Authorization: `Bearer ${conf.token}`,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  });
  let data = null;
  try { data = await res.json(); } catch { /* не JSON */ }
  if (!res.ok) throw Object.assign(new Error(data?.error || `HTTP ${res.status}`), { status: res.status });
  return data;
}

function sync() {
  if (!cloud) return Promise.resolve();
  // Не запускаем две синхронизации одновременно — вторая встанет в очередь.
  syncRunning = (syncRunning || Promise.resolve()).then(doSync, doSync);
  return syncRunning;
}

async function doSync() {
  if (!cloud) return;
  setCloudStatus('busy', 'Синхронизация…');

  // Снимок того, что отправляем: правки, сделанные во время запроса, останутся в очереди.
  const sent = JSON.parse(JSON.stringify(pending));
  try {
    const data = await api('/sync', {
      method: 'POST',
      body: JSON.stringify({
        upserts: Object.values(sent.upserts),
        deletes: Object.entries(sent.deletes).map(([id, updatedAt]) => ({ id, updatedAt })),
      }),
    });

    for (const [id, it] of Object.entries(sent.upserts)) {
      if (pending.upserts[id]?.updatedAt === it.updatedAt) delete pending.upserts[id];
    }
    for (const [id, ts] of Object.entries(sent.deletes)) {
      if (pending.deletes[id] === ts) delete pending.deletes[id];
    }

    // Берём список с сервера и накладываем сверху то, что ещё не успело уйти.
    const map = new Map(data.items.map((x) => [x.id, x]));
    for (const it of Object.values(pending.upserts)) map.set(it.id, it);
    for (const id of Object.keys(pending.deletes)) map.delete(id);
    items = [...map.values()];

    await persist();
    if (!views.list.hidden) render();
    setCloudStatus('ok', `Синхронизировано: ${new Date().toLocaleTimeString('ru')}. Нажмите, чтобы обновить.`);
  } catch (err) {
    const n = Object.keys(pending.upserts).length + Object.keys(pending.deletes).length;
    if (err.status === 401) { setCloudStatus('err', 'Сессия истекла — войдите заново (кнопка аккаунта вверху)'); return; }
    setCloudStatus('err', `Нет связи с облаком: ${err.message}` + (n ? `\nНе отправлено изменений: ${n} (отправятся позже)` : ''));
  }
}

/* ---------- Список ---------- */

function kindOf(it) {
  return it.kind === 'movie' ? 'movie' : 'series';
}

function filtered() {
  const q = $('#search').value.trim().toLowerCase();
  const kind = $('#kindFilter').value;
  const sort = $('#sortBy').value;

  const res = items.filter((it) => {
    if (statusFilter !== 'all' && it.status !== statusFilter) return false;
    if (kind !== 'all' && kindOf(it) !== kind) return false;
    if (!q) return true;
    return [it.title, it.notes, it.description, (it.tags || []).join(' '), ...allLinks(it)]
      .join(' ')
      .toLowerCase()
      .includes(q);
  });

  res.sort((a, b) => {
    if (sort === 'title') return a.title.localeCompare(b.title, 'ru');
    if (sort === 'rating') return (b.rating ?? -1) - (a.rating ?? -1);
    if (sort === 'year') return (b.year ?? 0) - (a.year ?? 0);
    return b.updatedAt - a.updatedAt;
  });
  return res;
}

function renderChips() {
  const kind = $('#kindFilter').value;
  const base = items.filter((it) => kind === 'all' || kindOf(it) === kind);
  const counts = { all: base.length };
  for (const it of base) counts[it.status] = (counts[it.status] || 0) + 1;

  const chip = (key, label) => el('button', {
    class: 'chip' + (statusFilter === key ? ' active' : ''),
    onclick: () => { statusFilter = key; render(); },
  }, label, counts[key] ? el('b', {}, counts[key]) : null);

  $('#chips').replaceChildren(
    chip('all', 'Все'),
    ...Object.entries(STATUS).map(([k, v]) => chip(k, v)),
  );

  const series = items.filter((x) => kindOf(x) === 'series').length;
  $('#stats').textContent = items.length ? `${series} ${plural(series, 'сериал', 'сериала', 'сериалов')} · ${items.length - series} ${plural(items.length - series, 'фильм', 'фильма', 'фильмов')}` : '';
}

// Переносит отличия из нового дерева в уже показанное: узлы на экране остаются те же,
// меняются только текст, атрибуты и обработчики. Так нет мигания и не сбивается наведение курсора.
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
  if ('value' in b && a.value !== b.value && b.nodeName !== 'IMG') a.value = b.value;
  const ac = [...a.childNodes];
  const bc = [...b.childNodes];
  for (let i = 0; i < bc.length; i++) {
    if (i < ac.length) morph(ac[i], bc[i]);
    else a.append(bc[i]);
  }
  for (let i = bc.length; i < ac.length; i++) ac[i].remove();
}

function render() {
  postersUsed = new Set();
  renderChips();
  const data = filtered();
  // Карточки, которые уже на экране, обновляем на месте (по id), новые вставляем, лишние убираем
  const shown = new Map([...listEl.children].map((li) => [li.dataset.id, li]));
  const nodes = data.map((it) => {
    const prev = shown.get(it.id);
    if (!prev) return card(it);
    shown.delete(it.id);
    reusePosters = false; // постер старой карточки остаётся на месте, новый img не забираем
    const fresh = card(it);
    reusePosters = true;
    morph(prev, fresh);
    return prev;
  });
  for (const li of shown.values()) li.remove();
  nodes.forEach((n, i) => { if (listEl.children[i] !== n) listEl.insertBefore(n, listEl.children[i] || null); });
  updateHud();
  const empty = $('#empty');
  empty.hidden = data.length > 0;
  empty.replaceChildren(...(items.length
    ? [el('span', { class: 'big' }, icon('searchx', 34)), 'Ничего не найдено.']
    : [el('span', { class: 'big' }, icon('logo', 34)), el('b', {}, 'Картотека пуста'), el('br'),
      'Нажмите ', el('span', { class: 'kbd' }, icon('link', 12)), ', чтобы добавить по ссылкам, или ',
      el('span', { class: 'kbd' }, icon('plus', 12)), ' — вручную.']));
}

function pad(n) {
  return String(n ?? 0).padStart(2, '0');
}

// Всплывающие меню карточки (статус, ссылки): открыто только одно; карточку с открытым меню
// поднимаем над соседними, чтобы меню не пряталось под следующей карточкой
function closePops() {
  document.querySelectorAll('.links-pop, .status-pop').forEach((p) => { p.hidden = true; });
  document.querySelectorAll('.card.menu-open').forEach((c) => c.classList.remove('menu-open'));
}
function togglePop(pop, open) {
  closePops();
  if (!open) return;
  pop.hidden = false;
  pop.closest('.card')?.classList.add('menu-open');
}

// Плашка статуса — кнопка: нажатие открывает список статусов, выбор сохраняется сразу
function statusBadge(it) {
  const pop = el('div', { class: 'status-pop', role: 'menu', hidden: true },
    ...Object.entries(STATUS).map(([k, v]) => el('button', {
      type: 'button', role: 'menuitemradio', class: 'status-opt' + (k === it.status ? ' sel' : ''),
      onclick: async (e) => {
        e.stopPropagation();
        closePops();
        if (k === it.status) return;
        await update(it.id, (x) => { x.status = k; });
        toast(`«${it.title}» — ${v}`);
      },
    }, el('span', { class: `dot st-${k}` }), v, k === it.status ? icon('check', 13) : null)));
  return el('div', { class: 'status-wrap' },
    el('button', {
      type: 'button', class: `badge badge-btn st-${it.status}`, title: 'Сменить статус', 'aria-haspopup': 'menu',
      // Меню ищем рядом с нажатой кнопкой, а не по замыканию: после обновления карточки на месте (morph)
      // замыкание указывало бы на копию меню, которой нет на экране
      onclick: (e) => {
        e.stopPropagation();
        const p = e.currentTarget.parentElement.querySelector('.status-pop');
        togglePop(p, p.hidden);
      },
    }, STATUS[it.status] || it.status, icon('chevron', 11)),
    pop);
}

function card(it) {
  const movie = kindOf(it) === 'movie';
  const meta = [icon(movie ? 'film' : 'tv', 13), movie ? 'Фильм' : 'Сериал', it.year ? ' · ' + it.year : null];

  const tags = (it.tags || []).length
    ? el('div', { class: 'tags' }, ...it.tags.slice(0, 5).map((t) => el('span', { class: 'tag', title: t }, t)),
      it.tags.length > 5 ? el('span', { class: 'tag more', title: it.tags.slice(5).join(', ') }, `+${it.tags.length - 5}`) : null)
    : null;

  const links = allLinks(it).filter(isSafeUrl);
  const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
  let link = null;
  if (links.length === 1) {
    link = el('a', { class: 'link icon-link', href: links[0], target: '_blank', rel: 'noopener', title: 'Открыть: ' + links[0] }, icon('external', 14));
  } else if (links.length > 1) {
    const pop = el('div', { class: 'links-pop', hidden: true },
      ...links.map((u) => el('a', { href: u, target: '_blank', rel: 'noopener', title: u }, host(u), icon('external', 12))));
    link = el('div', { class: 'links-wrap' },
      el('button', {
        type: 'button', class: 'icon-link links-btn', title: `Ссылок: ${links.length}`,
        onclick: (e) => {
          e.stopPropagation();
          const p = e.currentTarget.parentElement.querySelector('.links-pop');
          togglePop(p, p.hidden);
        },
      }, icon('external', 14), el('span', { class: 'links-count' }, String(links.length))),
      pop);
  }

  // Оценка — в строке «Сериал · год · ★ 8», чтобы ряд кнопок серии всегда помещался в одну строку
  const rating = it.rating !== null && it.rating !== undefined
    ? el('span', { class: 'meta-rating', title: 'Моя оценка' }, icon('star', 12), String(it.rating))
    : null;
  if (rating) meta.push(' · ', rating);

  const progress = movie
    ? el('div', { class: 'progress' },
      it.status !== 'done'
        ? el('button', { title: 'Отметить просмотренным', onclick: () => update(it.id, (x) => { x.status = 'done'; }), class: 'with-ic' }, icon('check', 14), 'Посмотрел')
        : null,
      el('span', { class: 'spacer' }), link)
    : el('div', { class: 'progress' },
      el('button', { title: 'Предыдущая серия', onclick: () => bump(it.id, -1), class: 'ep-btn' }, icon('minus', 14)),
      el('span', { class: 'ep' }, `S${pad(it.season)} · E${pad(it.episode)}`),
      el('button', { title: 'Следующая серия', onclick: () => bump(it.id, 1), class: 'ep-btn' }, icon('plus', 14)),
      el('button', { title: 'Следующий сезон (серия = 0)', onclick: () => nextSeason(it.id) }, 'Сезон +'),
      el('span', { class: 'spacer' }), link);

  return el('li', { class: 'card glass', 'data-id': it.id },
    el('div', { style: 'cursor:pointer', onclick: () => openForm(it.id), title: 'Редактировать' }, posterEl(it)),
    el('div', { class: 'card-body' },
      el('div', { class: 'card-hud hud' },
        el('span', {}, 'ID: ', cardCode(it)),
        el('span', { class: 'mini-hazard' }),
        movie ? null : el('span', {}, `S${pad(it.season)} `, el('b', {}, it.status === 'watching' ? 'ACTIVE' : '')),
        barcodeEl(it.id)),
      el('div', { class: 'card-head' },
        el('div', { style: 'min-width:0' },
          el('div', { class: 'card-title', title: 'Редактировать', onclick: () => openForm(it.id) }, it.title),
          el('div', { class: 'card-meta with-ic' }, ...meta),
        ),
        statusBadge(it),
      ),
      tags,
      !it.notes && it.description ? el('div', { class: 'card-desc' }, it.description) : null,
      it.notes ? el('div', { class: 'card-notes' }, it.notes) : null,
      progress,
    ),
  );
}

async function update(id, fn) {
  const it = items.find((x) => x.id === id);
  if (!it) return;
  const copy = { ...it };
  fn(copy);
  await saveItem(copy);
  render();
}

function bump(id, delta) {
  return update(id, (it) => {
    it.episode = Math.max(0, (it.episode || 0) + delta);
    if (delta > 0 && it.status === 'planned') it.status = 'watching';
  });
}

function nextSeason(id) {
  return update(id, (it) => {
    it.season = (it.season || 0) + 1;
    it.episode = 0;
  });
}

/* ---------- Навигация ---------- */

function show(name) {
  closeAllSelects();
  for (const [k, v] of Object.entries(views)) v.hidden = k !== name;
  document.body.scrollTop = 0;
}

function showList() {
  editingId = null;
  show('list');
  render();
}

/* ---------- Доступ к сайтам и чтение вкладки ---------- */

// Запросы самого расширения (только они — вкладки браузера не затрагиваются) уходят
// с User-Agent бота превью ссылок, как у Telegram. Многие кинотеатры (rezka и др.) показывают
// обычным запросам проверку «вы не бот», а таким ботам отдают страницу с названием и постером.
async function setupBotHeaders() {
  if (!isExt || !chrome.declarativeNetRequest) return;
  try {
    await chrome.declarativeNetRequest.updateSessionRules({
      removeRuleIds: [1],
      addRules: [{
        id: 1,
        priority: 1,
        action: {
          type: 'modifyHeaders',
          requestHeaders: [
            { header: 'user-agent', operation: 'set', value: 'TelegramBot (like TwitterBot)' },
            { header: 'origin', operation: 'remove' },
          ],
        },
        condition: { initiatorDomains: [chrome.runtime.id], resourceTypes: ['xmlhttprequest'] },
      }],
    });
  } catch (err) {
    console.warn('Не удалось настроить заголовки парсера', err);
  }
}

// Запрос доступа к сайтам — вызывать первым делом в обработчике клика (до любых await).
function requestSiteAccess(urls) {
  if (!isExt || !chrome.permissions) return Promise.resolve(true);
  const origins = [...new Set(urls.map((u) => new URL(u).origin + '/*'))];
  return chrome.permissions.request({ origins }).catch(() => false);
}

// Похоже ли, что вместо страницы сайт показал заглушку (капча, «доступ запрещён»)
function looksBlocked(d) {
  return !d.title || /captcha|robot|робот|не бот|are you human|verify you are|access denied|forbidden|attention required|just a moment|доступ (ограничен|запрещ)|^ой!?$|^oops/i.test(d.title);
}

// Подтягивает метаданные: сначала напрямую из браузера (с вашими cookie),
// а если сайт не пустил — через ваш Worker, который представляется ботом превью ссылок, как Telegram.
async function fetchMeta(url, direct = true) {
  let firstErr = null;
  if (direct) {
    try {
      const data = await Parser.fromUrl(url);
      if (!looksBlocked(data)) return data;
      firstErr = new Error('сайт показал проверку вместо страницы');
    } catch (err) {
      firstErr = err;
    }
  }
  if (!cloud) {
    throw new Error((firstErr ? firstErr.message + '. ' : '') + 'Войдите в аккаунт — тогда страницу скачает ваш Worker, как это делает Telegram');
  }
  try {
    const r = await api('/meta?url=' + encodeURIComponent(url));
    const data = Parser.parse(r.html, r.finalUrl);
    if (looksBlocked(data)) throw new Error('сайт не отдал название');
    if (!data.url) data.url = url;
    return data;
  } catch (err) {
    throw new Error(firstErr ? `${firstErr.message}; через облако тоже не вышло: ${err.message}` : err.message);
  }
}

async function readActiveTab() {
  if (!isExt) throw new Error('доступно только в установленном расширении');
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab?.url || !isSafeUrl(tab.url)) throw new Error('на этой вкладке нечего разобрать');
  let data = { title: '', url: tab.url };
  try {
    const [r] = await chrome.scripting.executeScript({
      target: { tabId: tab.id },
      func: () => document.documentElement.outerHTML,
    });
    if (r?.result) data = Parser.parse(r.result, tab.url);
  } catch { /* страница не даёт читать — берём хотя бы заголовок */ }
  if (!data.title) data.title = Parser.cleanTitle(tab.title || '');
  if (!data.url) data.url = tab.url;
  return data;
}

/* ---------- Форма ---------- */

function formKind() {
  return form.querySelector('input[name="kind"]:checked').value;
}

function setFormKind(k) {
  form.querySelector(`input[name="kind"][value="${k === 'movie' ? 'movie' : 'series'}"]`).checked = true;
  updateKindFields();
}

function updateKindFields() {
  const movie = formKind() === 'movie';
  form.querySelectorAll('.series-only').forEach((n) => { n.hidden = movie; });
}

function updatePosterPreview() {
  const box = $('#posterPreview');
  const fresh = posterEl({ title: form.title.value, poster: form.poster.value.trim() }, 'poster big');
  fresh.id = 'posterPreview';
  box.replaceWith(fresh);
}

function setFormMsg(text, cls = '') {
  const m = $('#formMsg');
  m.hidden = !text;
  m.className = 'msg ' + cls;
  m.replaceChildren(...(cls === 'busy' ? [el('span', { class: 'spinner' }), ' ', text] : [text]));
}

function openForm(id = null, prefill = null) {
  editingId = id;
  addSeparately = false;
  form.reset();
  setFormMsg('');
  $('#dupBox').hidden = true;
  const it = id ? items.find((x) => x.id === id) : prefill;
  $('#formTitle').textContent = id ? 'Редактирование' : 'Новая карточка';
  $('#deleteBtn').hidden = !id;
  $('#fromTabBtn').hidden = !!id;

  if (it) {
    form.title.value = it.title || '';
    form.status.value = it.status || 'planned';
    form.rating.value = it.rating ?? '';
    form.season.value = it.season ?? 1;
    form.episode.value = it.episode ?? 0;
    form.year.value = it.year ?? '';
    form.tags.value = (it.tags || []).join(', ');
    form.url.value = it.url || '';
    form.links.value = (it.links || []).join('\n');
    form.poster.value = it.poster || '';
    form.description.value = it.description || '';
    form.notes.value = it.notes || '';
  }
  setFormKind(it ? kindOf(it) : 'series');
  refreshSelects();
  updatePosterPreview();

  show('form');
  if (!id) form.url.focus(); else form.title.focus();
  if (!id && it) checkFormDup();
}

// Показ «уже есть в картотеке» прямо в форме новой карточки
function checkFormDup() {
  const box = $('#dupBox');
  if (editingId) { box.hidden = true; return []; }
  const data = { title: form.title.value.trim(), url: form.url.value.trim(), poster: form.poster.value.trim(),
    description: form.description.value.trim(), year: toNum(form.year.value),
    tags: form.tags.value.split(',').map((t) => t.trim()).filter(Boolean) };
  const matches = findMatches(data);
  box.hidden = !matches.length;
  if (!matches.length) return matches;
  const sameUrl = matches.find((m) => m.by === 'url');
  box.replaceChildren(
    el('div', { class: 'dup-head with-ic' }, icon('alert', 14),
      sameUrl ? 'Эта ссылка уже есть в картотеке' : 'Похоже, это уже есть в картотеке'),
    ...matches.map((m) => matchRow(m, data, () => showList())),
    el('div', { class: 'dup-foot' },
      el('span', { class: 'hint' }, addSeparately ? 'Будет добавлено отдельной карточкой' : 'Это другое?'),
      addSeparately ? null : el('button', {
        type: 'button', class: 'small with-ic',
        onclick: () => { addSeparately = true; form.requestSubmit(); },
      }, icon('plus', 13), 'Добавить отдельно')),
  );
  return matches;
}

let dupTimer;
const checkFormDupSoon = () => { clearTimeout(dupTimer); dupTimer = setTimeout(checkFormDup, 250); };

// Заполняет пустые поля формы найденными данными (что уже введено руками — не трогаем)
function fillForm(meta, overwrite = false) {
  const set = (name, value) => {
    if (value === null || value === undefined || value === '') return;
    if (overwrite || !String(form[name].value).trim()) form[name].value = value;
  };
  set('title', meta.title);
  set('url', meta.url);
  set('poster', meta.poster);
  set('description', meta.description);
  set('year', meta.year);
  if (meta.tags?.length) set('tags', meta.tags.join(', '));
  if (meta.kind) setFormKind(meta.kind);
  updatePosterPreview();
  checkFormDup();
}

$('#fetchMetaBtn').addEventListener('click', async () => {
  const url = form.url.value.trim();
  if (!isSafeUrl(url)) { setFormMsg('Сначала вставьте ссылку на страницу сериала или фильма', 'err'); return; }
  const allowed = await requestSiteAccess([url]);
  if (!allowed && !cloud) { setFormMsg('Без разрешения на этот сайт подтянуть данные не получится', 'err'); return; }
  setFormMsg('Загружаю страницу…', 'busy');
  try {
    const meta = await fetchMeta(url, allowed);
    fillForm({ ...meta, url: form.url.value.trim() || meta.url });
    setFormMsg('Готово — проверьте поля и сохраните', 'ok');
  } catch (err) {
    setFormMsg('Не получилось: ' + err.message + '. Попробуйте «Заполнить с текущей вкладки».', 'err');
  }
});

$('#fromTabBtn').addEventListener('click', async () => {
  setFormMsg('Читаю вкладку…', 'busy');
  try {
    fillForm(await readActiveTab(), true);
    setFormMsg('Заполнено с текущей вкладки', 'ok');
  } catch (err) {
    setFormMsg('Не получилось: ' + err.message, 'err');
  }
});

form.addEventListener('change', (e) => { if (e.target.name === 'kind') updateKindFields(); });
form.poster.addEventListener('change', updatePosterPreview);
form.title.addEventListener('input', () => { if (!form.poster.value.trim()) updatePosterPreview(); addSeparately = false; checkFormDupSoon(); });
form.url.addEventListener('input', () => { addSeparately = false; checkFormDupSoon(); });

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const title = form.title.value.trim();
  if (!title) return;

  let rating = toNum(form.rating.value);
  if (rating !== null) rating = Math.min(10, Math.max(0, Math.round(rating)));
  const kind = formKind();
  const poster = form.poster.value.trim();

  const data = {
    title,
    kind,
    status: form.status.value,
    rating,
    season: kind === 'movie' ? 0 : Math.max(0, toNum(form.season.value) ?? 0),
    episode: kind === 'movie' ? 0 : Math.max(0, toNum(form.episode.value) ?? 0),
    year: toNum(form.year.value),
    tags: form.tags.value.split(',').map((t) => t.trim()).filter(Boolean),
    url: form.url.value.trim(),
    links: [...new Set(form.links.value.split(/\s+/).map((l) => l.trim()).filter(isSafeUrl))]
      .filter((l) => normUrl(l) !== normUrl(form.url.value.trim())).slice(0, 20),
    poster: isSafeUrl(poster) ? poster : '',
    description: form.description.value.trim(),
    notes: form.notes.value.trim(),
  };

  if (editingId) {
    const it = items.find((x) => x.id === editingId);
    await saveItem({ ...it, ...data });
    toast('Сохранено');
  } else {
    if (!addSeparately && checkFormDup().length) {
      setFormMsg('Такое уже есть — добавьте ссылку к найденной карточке или нажмите «Добавить отдельно»', 'err');
      $('#dupBox').scrollIntoView({ behavior: 'smooth', block: 'center' });
      return;
    }
    await saveItem({ id: uid(), createdAt: Date.now(), ...data });
    toast(`«${title}» добавлен в картотеку`);
  }
  showList();
});

/* ---------- Совпадения: такая карточка уже есть? ---------- */

// Название без регистра, «ё», скобок и знаков препинания: «Шерлок (сериал, 2010)» → «шерлок»
function normTitle(t) {
  return String(t || '').toLowerCase().replace(/ё/g, 'е')
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
}

// Все ссылки карточки: основная + дополнительные
const allLinks = (it) => [it.url, ...(it.links || [])].filter(Boolean);
const hasLink = (it, url) => { const u = normUrl(url); return !!u && allLinks(it).some((l) => normUrl(l) === u); };

// Названия совпадают, если равны или одно входит в другое («Декстер» ⊂ «Декстер: Воскрешение»)
function titlesMatch(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  const [s, l] = a.length < b.length ? [a, b] : [b, a];
  return s.length >= 3 && l.includes(s);
}

// Похожие карточки: сначала с той же ссылкой, потом с точным названием, потом с похожим
function findMatches({ title, url }, exceptId = null) {
  const t = normTitle(title);
  const res = [];
  for (const x of items) {
    if (x.id === exceptId) continue;
    const byUrl = url && hasLink(x, url);
    const xt = normTitle(x.title);
    if (byUrl) res.push({ item: x, by: 'url', rank: 0 });
    else if (t && xt === t) res.push({ item: x, by: 'title', rank: 1 });
    else if (titlesMatch(t, xt)) res.push({ item: x, by: 'similar', rank: 2 });
  }
  return res.sort((a, b) => a.rank - b.rank).slice(0, 3);
}

// Прикрепить ссылку (и недостающие данные) к уже существующей карточке
async function attachLink(id, data) {
  await update(id, (x) => {
    const u = (data.url || '').trim();
    if (u && isSafeUrl(u) && !hasLink(x, u)) {
      if (!x.url) x.url = u;
      else x.links = [...(x.links || []), u];
    }
    if (!x.poster && data.poster) x.poster = data.poster;
    if (!x.description && data.description) x.description = data.description;
    if (!x.year && data.year) x.year = data.year;
    if (!(x.tags || []).length && data.tags?.length) x.tags = data.tags;
  });
}

const matchNote = (m) => (m.by === 'url' ? 'та же ссылка' : m.by === 'title' ? 'то же название' : 'похожее название');

// Строка «уже есть» с кнопками: добавить ссылку к найденной карточке / открыть её
function matchRow(m, data, onLinked) {
  const it = m.item;
  const linked = !data.url || hasLink(it, data.url);
  return el('div', { class: 'dup-row' },
    posterEl(it, 'poster tiny'),
    el('div', { class: 'dup-info' },
      el('div', { class: 'dup-title' }, it.title),
      el('div', { class: 'card-meta' }, [kindOf(it) === 'movie' ? 'Фильм' : 'Сериал', it.year, STATUS[it.status], matchNote(m)].filter(Boolean).join(' · ')),
    ),
    linked
      ? el('button', { type: 'button', class: 'small', onclick: () => { showList(); openForm(it.id); } }, 'Открыть')
      : el('button', {
        type: 'button', class: 'small primary with-ic', title: 'Добавить эту ссылку в найденную карточку',
        onclick: async () => { await attachLink(it.id, data); toast(`Ссылка добавлена к «${it.title}»`); onLinked?.(it); },
      }, icon('link', 13), 'Добавить ссылку'),
  );
}

$('#deleteBtn').addEventListener('click', async () => {
  const it = items.find((x) => x.id === editingId);
  if (!it || !confirm(`Удалить «${it.title}» из картотеки?`)) return;
  await removeItem(it.id);
  toast('Удалено');
  showList();
});

/* ---------- Парсер ссылок: массовое создание карточек ---------- */

let parsed = []; // [{ url, state: 'loading'|'ok'|'err', error, data, checked, dup }]

function setParseMsg(text, cls = '') {
  const m = $('#parseMsg');
  m.className = 'msg ' + cls;
  m.replaceChildren(...(cls === 'busy' ? [el('span', { class: 'spinner' }), ' ', text] : [text]));
}

function renderParsed() {
  $('#parseList').replaceChildren(...parsed.map((p, i) => {
    if (p.state === 'loading') {
      return el('li', { class: 'pcard glass' },
        el('div', { class: 'poster' }, el('span', { class: 'spinner' })),
        el('div', { class: 'card-body' },
          el('div', { class: 'card-meta' }, 'Загружаю…'),
          el('div', { class: 'card-desc' }, p.url)));
    }
    const d = p.data;
    const kindChip = el('span', {
      class: 'tag kind-toggle',
      title: 'Нажмите, чтобы поменять тип',
      onclick: () => { d.kind = d.kind === 'movie' ? 'series' : 'movie'; renderParsed(); },
    }, icon(d.kind === 'movie' ? 'film' : 'tv', 12), d.kind === 'movie' ? 'Фильм' : 'Сериал');

    return el('li', { class: 'pcard glass' + (p.state === 'err' ? ' err' : '') + (p.checked || (p.match && !p.separate) ? '' : ' off') },
      el('input', {
        type: 'checkbox', class: 'check', checked: p.checked, title: 'Добавить эту карточку',
        onchange: (e) => { p.checked = e.target.checked; renderParsed(); updateParseFooter(); },
      }),
      posterEl(d),
      el('div', { class: 'card-body' },
        el('input', {
          class: 'ptitle', value: d.title, placeholder: 'Название',
          oninput: (e) => {
            d.title = e.target.value;
            if (d.title.trim() && !p.checked && p.state === 'err') { p.checked = true; updateParseFooter(); e.target.closest('.pcard').classList.remove('off'); e.target.closest('.pcard').querySelector('.check').checked = true; }
          },
        }),
        el('div', { class: 'card-meta' }, kindChip, d.year ? String(d.year) : null, ...(d.tags || []).slice(0, 3).map((t) => el('span', { class: 'tag' }, t))),
        p.state === 'err' ? el('div', { class: 'err-text' }, `Не разобрал: ${p.error}. Можно ввести название вручную.`) : null,
        p.match && !p.separate ? el('div', { class: 'dup dup-inline' },
          el('div', { class: 'dup-head with-ic' }, icon('alert', 13),
            p.match.by === 'url' ? 'Эта ссылка уже есть в картотеке' : 'Похоже, уже есть в картотеке'),
          matchRow(p.match, d, () => { parsed = parsed.filter((x) => x !== p); renderParsed(); }),
          el('div', { class: 'dup-foot' },
            el('button', {
              type: 'button', class: 'small with-ic',
              onclick: () => { p.separate = true; p.checked = true; renderParsed(); },
            }, icon('plus', 13), 'Добавить отдельно'))) : null,
        p.match && p.separate ? el('div', { class: 'hint' }, 'Будет добавлено отдельной карточкой') : null,
        d.description ? el('div', { class: 'card-desc' }, d.description) : null,
        el('a', { class: 'link', href: d.url || p.url, target: '_blank', rel: 'noopener' }, new URL(p.url).hostname.replace(/^www\./, ''), ' ', icon('external', 11)),
      ),
    );
  }));
  updateParseFooter();
}

function updateParseFooter() {
  const ready = parsed.filter((p) => p.state !== 'loading');
  const n = parsed.filter((p) => p.checked && p.state !== 'loading' && p.data.title.trim()).length;
  $('#parseFooter').hidden = ready.length === 0;
  $('#parseAddBtn').textContent = n ? `Добавить ${n}` : 'Добавить';
  $('#parseAddBtn').disabled = n === 0;
}

async function runPool(list, limit, fn) {
  let next = 0;
  const worker = async () => { while (next < list.length) { const i = next++; await fn(list[i], i); } };
  await Promise.all(Array.from({ length: Math.min(limit, list.length) }, worker));
}

function addParsed(url, data, state = 'ok', error = '') {
  const d = {
    title: data.title || '',
    kind: data.kind || 'series',
    poster: data.poster || '',
    description: data.description || '',
    year: data.year ?? null,
    tags: data.tags || [],
    url: data.url || url,
  };
  const match = findMatches(d.title ? d : { url })[0] || null;
  return { url, state, error, data: d, match, separate: false, checked: state === 'ok' && !match };
}

$('#parseBtn').addEventListener('click', () => {
  show('parse');
  $('#urlsInput').focus();
});
$('#parseBackBtn').addEventListener('click', showList);

$('#parseRunBtn').addEventListener('click', async () => {
  const urls = Parser.extractUrls($('#urlsInput').value);
  if (!urls.length) { setParseMsg('Не нашёл ни одной ссылки. Вставьте адреса, начинающиеся с https://', 'err'); return; }

  const known = new Set(parsed.map((p) => p.url));
  const fresh = urls.filter((u) => !known.has(u));
  if (!fresh.length) { setParseMsg('Эти ссылки уже разобраны ниже', ''); return; }

  const allowed = await requestSiteAccess(fresh);
  if (!allowed && !cloud) { setParseMsg('Нужно разрешение на чтение этих сайтов — без него данные не подтянуть', 'err'); return; }

  const start = parsed.length;
  parsed.push(...fresh.map((url) => ({ url, state: 'loading', data: { title: '', url }, checked: false })));
  renderParsed();
  $('#parseRunBtn').disabled = true;
  setParseMsg(`Разбираю ${fresh.length} ${plural(fresh.length, 'ссылку', 'ссылки', 'ссылок')}…`, 'busy');

  await runPool(fresh, 4, async (url, i) => {
    try {
      parsed[start + i] = addParsed(url, await fetchMeta(url, allowed));
    } catch (err) {
      parsed[start + i] = addParsed(url, { url }, 'err', err.message);
    }
    renderParsed();
  });

  $('#parseRunBtn').disabled = false;
  $('#urlsInput').value = '';
  const bad = parsed.slice(start).filter((p) => p.state === 'err').length;
  setParseMsg(bad ? `Готово. Не удалось разобрать: ${bad}. Для них откройте страницу и нажмите «Текущая вкладка».` : 'Готово — проверьте карточки и нажмите «Добавить»', bad ? 'err' : 'ok');
});

$('#parseTabBtn').addEventListener('click', async () => {
  setParseMsg('Читаю вкладку…', 'busy');
  try {
    const data = await readActiveTab();
    if (parsed.some((p) => p.url === data.url)) { setParseMsg('Эта страница уже в списке ниже'); return; }
    parsed.push(addParsed(data.url, data));
    renderParsed();
    setParseMsg('Добавлено из текущей вкладки', 'ok');
  } catch (err) {
    setParseMsg('Не получилось: ' + err.message, 'err');
  }
});

$('#parseAddBtn').addEventListener('click', async () => {
  const status = $('#parseStatus').value;
  const chosen = parsed.filter((p) => p.checked && p.state !== 'loading' && p.data.title.trim());
  if (!chosen.length) return;
  const now = Date.now();
  const newItems = chosen.map((p) => {
    const d = p.data;
    return {
      id: uid(),
      createdAt: now,
      title: d.title.trim(),
      kind: d.kind === 'movie' ? 'movie' : 'series',
      status,
      rating: null,
      season: d.kind === 'movie' ? 0 : 1,
      episode: 0,
      year: d.year,
      tags: d.tags,
      url: d.url,
      links: [],
      poster: d.poster,
      description: d.description,
      notes: '',
    };
  });
  await saveItems(newItems);
  parsed = parsed.filter((p) => !chosen.includes(p));
  renderParsed();
  setParseMsg('');
  toast(`Добавлено ${newItems.length} ${plural(newItems.length, 'карточка', 'карточки', 'карточек')}`);
  if (!parsed.length) showList();
});

function plural(n, one, few, many) {
  const m10 = n % 10, m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
}

/* ---------- Списки, фильтры ---------- */

$('#backBtn').addEventListener('click', showList);
$('#addBtn').addEventListener('click', () => openForm());
$('#search').addEventListener('input', render);
$('#kindFilter').addEventListener('change', render);
$('#sortBy').addEventListener('change', render);
$('#cloudStatus').addEventListener('click', () => sync());
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && views.list.hidden) { e.preventDefault(); showList(); }
});

/* ---------- Аккаунт: вход через Telegram ---------- */

const DEFAULT_API = 'https://kartoteka-api.trimadgic.workers.dev';
const sForm = $('#settingsForm');

function setSettingsMsg(text, cls = '') {
  const m = $('#settingsMsg');
  m.replaceChildren(...(cls === 'busy' ? [el('span', { class: 'spinner' }), ' ', text] : [text]));
  m.className = 'msg ' + (cls === 'busy' ? '' : cls);
}

function avatarEl(user, cls) {
  const letter = (user?.name || '?').trim().charAt(0).toUpperCase();
  const box = el('div', { class: cls }, letter);
  if (user?.photo && isSafeUrl(user.photo)) {
    const img = el('img', { src: user.photo, alt: '', referrerpolicy: 'no-referrer', onerror: () => { img.remove(); box.textContent = letter; } });
    box.textContent = '';
    box.append(img);
  }
  return box;
}

// Кнопка аккаунта в шапке: аватар, если вошли
let accountBtnKey = null;
function renderAccountButton() {
  const b = $('#settingsBtn');
  const u = cloud?.user;
  const key = u ? u.name + '|' + (u.photo || '') : '';
  if (key === accountBtnKey) return; // ничего не поменялось — не трогаем, чтобы аватар не мигал
  accountBtnKey = key;
  b.title = u ? `${u.name} — аккаунт` : 'Войти через Telegram';
  b.classList.toggle('has-avatar', !!u);
  b.replaceChildren(u ? avatarEl(u, 'avatar-btn') : icon('user', 17));
}

function renderAccount() {
  const u = cloud?.user;
  $('#accountBox').hidden = !cloud;
  $('#loginBox').hidden = !!cloud;
  if (cloud) {
    $('#accountAvatar').replaceWith(Object.assign(avatarEl(u || { name: '☁' }, 'avatar'), { id: 'accountAvatar' }));
    $('#accountName').textContent = u?.name || 'Облако подключено';
    $('#accountSub').textContent = cloud.mode === 'key'
      ? 'Вход по ключу · ' + new URL(cloud.url).hostname
      : (u?.username ? '@' + u.username + ' · ' : '') + 'Telegram';
  } else {
    sForm.url.value = '';
    sForm.token.value = '';
  }
  renderAccountButton();
  renderShare();
}

$('#settingsBtn').addEventListener('click', () => {
  renderAccount();
  setSettingsMsg(cloud ? '' : 'Сейчас картотека хранится только в этом браузере.');
  show('settings');
});
$('#settingsBackBtn').addEventListener('click', showList);

// Подключение к облаку после входа (по Telegram или по ключу)
async function connect(conf) {
  const { user } = await api('/me', {}, conf);
  const prevUser = await kv.get('lastUserId', null);
  // Тот же человек (или первый вход, или раньше был вход по ключу) — объединяем локальную картотеку с облачной.
  // Другой аккаунт на этом компьютере — локальную копию прежнего не переносим в чужую картотеку.
  const sameOwner = prevUser === null || prevUser === '' || prevUser === user.id;
  if (sameOwner) {
    pending = { upserts: Object.fromEntries(items.map((it) => [it.id, it])), deletes: {} };
  } else {
    items = [];
    pending = { upserts: {}, deletes: {} };
  }
  cloud = { ...conf, user };
  await kv.set('cloud', cloud);
  await kv.set('lastUserId', user.id);
  await persist();
  await sync();
  renderAccount();
  return user;
}

// Вход открывается в обычной вкладке: страница Telegram не показывается во встроенных окнах
// (chrome.identity.launchWebAuthFlow). После входа сервер вернёт на auth.html расширения,
// а подключение завершится при следующем открытии окна расширения (finishPendingLogin).
$('#tgLoginBtn').addEventListener('click', async () => {
  const base = (sForm.url.value.trim() || DEFAULT_API).replace(/\/+$/, '');
  if (!isExt) { setSettingsMsg('Вход работает только в установленном расширении', 'err'); return; }
  if (!/^https:\/\//.test(base)) { setSettingsMsg('Адрес сервера должен начинаться с https://', 'err'); return; }
  await kv.set('loginStarted', { api: base, at: Date.now() });
  await chrome.tabs.create({ url: `${base}/auth/telegram?ext=${chrome.runtime.id}` });
  window.close();
});

async function finishPendingLogin() {
  const pl = await kv.get('pendingLogin', null);
  if (!pl) return;
  await kv.set('pendingLogin', null);
  if (Date.now() - pl.at > 30 * 60 * 1000) return; // слишком старый вход — пусть войдут заново
  try {
    const user = await connect({ url: pl.url, token: pl.token, mode: 'telegram' });
    toast(`Вы вошли как ${user.name}`);
  } catch (err) {
    toast('Не удалось завершить вход: ' + err.message);
  }
}

sForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const conf = { url: (sForm.url.value.trim() || DEFAULT_API).replace(/\/+$/, ''), token: sForm.token.value.trim(), mode: 'key' };
  if (!/^https:\/\//.test(conf.url)) return setSettingsMsg('Адрес должен начинаться с https://', 'err');
  if (!conf.token) return setSettingsMsg('Введите ключ доступа', 'err');
  setSettingsMsg('Проверяю ключ…', 'busy');
  try {
    await connect(conf);
    setSettingsMsg(`Подключено. Записей в картотеке: ${items.length}.`, 'ok');
  } catch (err) {
    setSettingsMsg('Не удалось подключиться: ' + err.message, 'err');
  }
});

$('#syncNowBtn').addEventListener('click', async () => {
  setSettingsMsg('Синхронизирую…', 'busy');
  await sync();
  setSettingsMsg($('#cloudStatus').title.split('.')[0], $('#cloudStatus').classList.contains('err') ? 'err' : 'ok');
});

$('#logoutBtn').addEventListener('click', async () => {
  if (!confirm('Выйти из аккаунта? Картотека останется на этом компьютере, но перестанет синхронизироваться.')) return;
  await sync(); // отправим то, что не успело уйти
  if (cloud?.mode !== 'key') { try { await api('/auth/logout', { method: 'POST' }); } catch { /* сессия и так недействительна */ } }
  cloud = null;
  pending = { upserts: {}, deletes: {} };
  await kv.set('cloud', null);
  await kv.set('pending', pending);
  setCloudStatus('off', '');
  renderAccount();
  setSettingsMsg('Вы вышли. Картотека хранится только в этом браузере.');
});

/* ---------- Публичность своей картотеки ---------- */

function renderShare() {
  const base = (cloud?.url || DEFAULT_API).replace(/\/+$/, '');
  for (const a of document.querySelectorAll('.web-link')) a.href = base + '/' + (a.closest('#peopleView') ? '#/catalog/all' : '');
  const tgUser = cloud && cloud.mode !== 'key';
  $('#shareRow').hidden = !tgUser;
  const on = !!cloud?.user?.public;
  const sw = $('#shareSwitch');
  sw.classList.toggle('on', on);
  sw.setAttribute('aria-checked', String(on));
  // Ссылка на Mini App: имя бота знает сервер
  const a = $('#tgAppLink');
  a.hidden = true;
  if (!tgUser) return;
  // Флаг «открыта ли картотека» мог поменяться в Mini App — уточняем у сервера
  api('/me').then(async ({ user }) => {
    if (!cloud || !user) return;
    cloud.user = { ...cloud.user, ...user };
    await kv.set('cloud', cloud);
    sw.classList.toggle('on', !!user.public);
    sw.setAttribute('aria-checked', String(!!user.public));
  }).catch(() => {});
  fetch(cloud.url + '/config').then((r) => r.json()).then((d) => {
    if (d.bot) { a.href = 'https://t.me/' + encodeURIComponent(d.bot); a.hidden = false; }
  }).catch(() => {});
}

$('#shareSwitch').addEventListener('click', async () => {
  if (!cloud) return;
  const next = !cloud.user?.public;
  $('#shareSwitch').classList.toggle('on', next);
  try {
    const d = await api('/me/public', { method: 'POST', body: JSON.stringify({ public: next }) });
    cloud.user = { ...cloud.user, public: d.public, publicId: d.publicId };
    await kv.set('cloud', cloud);
    setSettingsMsg(d.public ? 'Картотека видна всем в «Подборках». Заметки скрыты.' : 'Картотека снова видна только вам.', 'ok');
  } catch (err) {
    setSettingsMsg('Не получилось: ' + err.message, 'err');
  }
  renderShare();
});

/* ---------- Подборки других людей ---------- */

const peopleBase = () => (cloud?.url || DEFAULT_API).replace(/\/+$/, '');
let peopleCache = null;
let personState = null; // { id, info, items, filter }

async function publicGet(path) {
  const res = await fetch(peopleBase() + path);
  let data = null;
  try { data = await res.json(); } catch { /* не JSON */ }
  if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
  return data;
}

function emptyBox(title, text) {
  return el('div', { class: 'empty' }, el('div', { class: 'big' }, icon('users', 30)), el('b', {}, title), text);
}

async function openPeople() {
  personState = null;
  show('people');
  $('#peopleTitle').textContent = 'Подборки';
  $('#peopleHud').textContent = 'CATALOGS';
  const body = $('#peopleBody');
  if (!peopleCache) body.replaceChildren(el('div', { class: 'empty' }, el('span', { class: 'spinner' })));
  try {
    peopleCache = (await publicGet('/people')).people || [];
  } catch (err) {
    body.replaceChildren(emptyBox('Не загрузилось', err.message));
    return;
  }
  if (personState || views.people.hidden) return;
  const myPid = cloud?.user?.publicId;
  body.replaceChildren(
    el('div', { class: 'hud-row hud', style: 'margin-bottom:10px' }, el('span', {}, 'OPEN // PEOPLE'), el('span', { class: 'rule' }),
      el('span', {}, 'QTY: ', el('b', {}, String(peopleCache.length)))),
    peopleCache.length
      ? el('div', { class: 'list' }, ...peopleCache.map((p) => el('button', { type: 'button', class: 'person glass', onclick: () => openPerson(p.id) },
        el('div', { class: 'p-top' }, avatarEl(p, 'avatar sm'),
          el('div', { style: 'min-width:0;flex:1' },
            el('div', { class: 'p-name' }, p.name, p.id === myPid ? el('span', { class: 'you' }, 'ВЫ') : null),
            el('div', { class: 'card-meta' }, `${p.total} карт. · смотрит ${p.watching} · просмотрено ${p.done}`)),
          el('span', { class: 'p-go' }, icon('chevron', 18))),
        p.posters.length ? el('div', { class: 'strip' }, ...[0, 1, 2, 3].map((i) => {
          const u = p.posters[i];
          const b = el('div');
          if (u && isSafeUrl(u)) b.append(el('img', { src: u, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer', onerror: (e) => e.target.remove() }));
          return b;
        })) : null)))
      : emptyBox('Пока пусто', cloud && cloud.mode !== 'key'
        ? 'Никто ещё не открыл свою картотеку. Включите «Показывать в подборках» в аккаунте.'
        : 'Никто ещё не открыл свою картотеку. Войдите через Telegram, чтобы показать свою.'),
  );
}

async function openPerson(pid) {
  personState = { id: pid, filter: 'all' };
  $('#peopleBody').replaceChildren(el('div', { class: 'empty' }, el('span', { class: 'spinner' })));
  document.body.scrollTop = 0;
  try {
    const d = await publicGet('/people/' + encodeURIComponent(pid));
    if (personState?.id !== pid) return;
    Object.assign(personState, { info: d.person, items: d.items || [] });
    renderPerson();
  } catch (err) {
    $('#peopleBody').replaceChildren(emptyBox('Не открылось', err.message));
  }
}

function theirCard(it) {
  const movie = kindOf(it) === 'movie';
  const mine = findMatches({ title: it.title, url: it.url })[0];
  const take = el('button', {
    type: 'button', class: 'take' + (mine ? '' : ' primary'), disabled: !!mine,
    title: mine ? 'У вас уже есть: ' + mine.item.title : 'Добавить в свою картотеку как «Буду смотреть»',
    onclick: async () => {
      const now = Date.now();
      await saveItem({
        id: uid(), createdAt: now, title: it.title, kind: movie ? 'movie' : 'series', status: 'planned', rating: null,
        season: movie ? 0 : 1, episode: 0, year: it.year ?? null, tags: it.tags || [], url: it.url || '',
        links: (it.links || []).filter(isSafeUrl).slice(0, 20), poster: it.poster || '', description: it.description || '', notes: '',
      });
      toast(`«${it.title}» — в вашей картотеке`);
      renderPerson(true);
    },
  }, icon(mine ? 'check' : 'plus', 13), mine ? 'Уже есть' : 'Себе');
  const links = [it.url, ...(it.links || [])].filter(isSafeUrl);
  return el('li', { class: 'card glass' },
    posterEl(it, 'poster nocache'),
    el('div', { class: 'card-body' },
      el('div', { class: 'card-hud hud' }, el('span', {}, 'ID: ', cardCode(it)), el('span', { class: 'mini-hazard' }), barcodeEl(it.id)),
      el('div', { class: 'card-head' },
        el('div', { style: 'min-width:0' },
          el('div', { class: 'card-title', style: 'cursor:default' }, it.title),
          el('div', { class: 'card-meta with-ic' }, icon(movie ? 'film' : 'tv', 13), movie ? 'Фильм' : 'Сериал', it.year ? ' · ' + it.year : null)),
        el('span', { class: `badge static st-${it.status}` }, STATUS[it.status] || it.status)),
      (it.tags || []).length ? el('div', { class: 'tags' }, ...it.tags.slice(0, 4).map((t) => el('span', { class: 'tag' }, t))) : null,
      it.description ? el('div', { class: 'card-desc' }, it.description) : null,
      el('div', { class: 'progress' },
        movie ? null : el('span', { class: 'ep plain' }, `S${pad(it.season)} · E${pad(it.episode)}`),
        it.rating !== null && it.rating !== undefined ? el('span', { class: 'rating' }, icon('star', 13), String(it.rating)) : null,
        el('span', { class: 'spacer' }),
        links[0] ? el('a', { class: 'icon-link', href: links[0], target: '_blank', rel: 'noopener', title: links[0] }, icon('external', 14)) : null,
        take)));
}

function renderPerson(keepScroll = false) {
  const s = personState;
  if (!s?.info) return;
  const y = document.body.scrollTop;
  $('#peopleTitle').textContent = s.info.name;
  $('#peopleHud').textContent = 'CATALOG_' + s.id.slice(0, 6).toUpperCase();
  const counts = {};
  for (const x of s.items) counts[x.status] = (counts[x.status] || 0) + 1;
  const list = s.items.filter((x) => s.filter === 'all' || x.status === s.filter);
  const chip = (k, label, n) => el('button', {
    type: 'button', class: 'chip' + (s.filter === k ? ' active' : ''),
    onclick: () => { s.filter = k; renderPerson(); },
  }, label, el('b', {}, String(n)));
  $('#peopleBody').replaceChildren(
    el('div', { class: 'glass panel', style: 'margin-bottom:12px' },
      el('div', { class: 'p-top' }, avatarEl(s.info, 'avatar'),
        el('div', { style: 'min-width:0' },
          el('div', { class: 'account-name' }, s.info.name),
          el('div', { class: 'card-meta' }, `${s.items.length} карточек · «Себе» добавит как «Буду смотреть»`))),
      el('div', { class: 'chips' }, chip('all', 'Все', s.items.length),
        ...Object.entries(STATUS).filter(([k]) => counts[k]).map(([k, v]) => chip(k, v, counts[k])))),
    list.length ? el('ul', { class: 'list' }, ...list.map(theirCard)) : emptyBox('Пусто', 'В этом разделе ничего нет'),
  );
  if (keepScroll) document.body.scrollTop = y;
}

$('#peopleBtn').addEventListener('click', openPeople);
$('#peopleBackBtn').addEventListener('click', () => {
  if (personState) openPeople(); else showList();
});

/* ---------- Экспорт / импорт ---------- */

$('#exportBtn').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(items, null, 2)], { type: 'application/json' });
  const a = el('a', {
    href: URL.createObjectURL(blob),
    download: `kartoteka-${new Date().toISOString().slice(0, 10)}.json`,
  });
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
});

$('#importInput').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    if (!Array.isArray(data)) throw new Error('Ожидался массив');
    const now = Date.now();
    const clean = data
      .filter((x) => x && typeof x.title === 'string' && x.title.trim())
      .map((x) => ({
        id: typeof x.id === 'string' ? x.id : uid(),
        title: x.title.trim(),
        kind: x.kind === 'movie' ? 'movie' : 'series',
        status: STATUS[x.status] ? x.status : 'planned',
        rating: toNum(x.rating),
        season: toNum(x.season) ?? 1,
        episode: toNum(x.episode) ?? 0,
        year: toNum(x.year),
        tags: Array.isArray(x.tags) ? x.tags.map(String) : [],
        url: typeof x.url === 'string' ? x.url : '',
        links: Array.isArray(x.links) ? x.links.filter((l) => typeof l === 'string' && isSafeUrl(l)) : [],
        poster: typeof x.poster === 'string' && isSafeUrl(x.poster) ? x.poster : '',
        description: typeof x.description === 'string' ? x.description : '',
        notes: typeof x.notes === 'string' ? x.notes : '',
        createdAt: toNum(x.createdAt) ?? now,
        updatedAt: now, // импорт считается свежей правкой
      }));

    const replace = items.length
      ? confirm(`В файле ${clean.length} записей.\nОК — заменить текущую картотеку,\nОтмена — добавить к существующей.`)
      : true;

    if (replace) {
      const keep = new Set(clean.map((x) => x.id));
      for (const it of items) if (!keep.has(it.id)) queueDelete(it.id);
      items = clean;
      clean.forEach(queueUpsert);
    } else {
      const ids = new Set(items.map((x) => x.id));
      const added = clean.filter((x) => !ids.has(x.id));
      items.push(...added);
      added.forEach(queueUpsert);
    }
    await persist();
    render();
    scheduleSync(0);
    toast(`Импортировано: ${clean.length}`);
  } catch (err) {
    alert('Не удалось импортировать файл: ' + err.message);
  }
});

/* ---------- Старт ---------- */

(async () => {
  setupBotHeaders();
  items = await kv.get('series', []);
  cloud = await kv.get('cloud', null);
  pending = await kv.get('pending', { upserts: {}, deletes: {} });
  render();
  renderAccountButton();
  await finishPendingLogin();
  if (cloud) {
    setCloudStatus('busy', 'Синхронизация…');
    sync();
  } else {
    setCloudStatus('off', '');
  }
})();

// Закрыть список ссылок карточки по клику мимо
document.addEventListener('click', closePops);
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closePops(); });
