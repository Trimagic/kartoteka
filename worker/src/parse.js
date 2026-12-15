// Серверная копия parser.js из расширения (в Worker нет DOMParser — разбираем регулярками).
// Источники по приоритету: JSON-LD (schema.org) → Open Graph / Twitter → <title> и <meta description>.

const LD_PRIORITY = ['TVSeries', 'Movie', 'CreativeWorkSeries', 'TVSeason', 'TVEpisode', 'VideoObject'];
const SERIES_TYPES = new Set(['TVSeries', 'CreativeWorkSeries', 'TVSeason', 'TVEpisode']);

const NAMED = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', laquo: '«', raquo: '»', mdash: '—', ndash: '–',
  hellip: '…', copy: '©', reg: '®', trade: '™', bull: '•', middot: '·', lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”',
};

export function decodeEntities(s) {
  if (!s || !/&[#\w]+;/.test(s)) return s || '';
  return s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      try { return String.fromCodePoint(code); } catch { return m; }
    }
    return NAMED[e.toLowerCase()] ?? m;
  });
}

export function absUrl(u, base) {
  if (!u || typeof u !== 'string') return '';
  try {
    const x = new URL(decodeEntities(u.trim()), base);
    return x.protocol === 'http:' || x.protocol === 'https:' ? x.href : '';
  } catch {
    return '';
  }
}

function attrs(tag) {
  const out = {};
  const re = /([\w:-]+)\s*=\s*("([^"]*)"|'([^']*)'|([^\s"'>]+))/g;
  let m;
  while ((m = re.exec(tag))) out[m[1].toLowerCase()] = m[3] ?? m[4] ?? m[5] ?? '';
  return out;
}

function firstString(v) {
  if (!v) return '';
  if (typeof v === 'string') return v;
  if (Array.isArray(v)) return firstString(v[0]);
  if (typeof v === 'object') return firstString(v.url || v.contentUrl || v['@id'] || v.name || '');
  return '';
}

function findYear(...texts) {
  for (const t of texts) {
    const m = String(t || '').match(/\b(18[89]\d|19\d\d|20\d\d|21\d\d)\b/);
    if (m) return Number(m[1]);
  }
  return null;
}

export function cleanTitle(t) {
  let s = decodeEntities(String(t || '')).replace(/\s+/g, ' ').trim();
  s = s.replace(/\s*[([][^)\]]*(\d{4}|сериал|фильм|сезон|серии|series|season|film|movie|\btv\b|мини)[^)\]]*[)\]]/gi, '');
  s = s.split(/\s+[|—–·•]\s+|\s+-\s+/)[0];
  s = s.replace(/\s*(смотреть|watch)\s.*$/i, '');
  s = s.replace(/\s*[-–—:,]\s*$/, '');
  return s.trim().slice(0, 200);
}

function collectLd(html) {
  const found = [];
  const re = /<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) {
    let data;
    try { data = JSON.parse(m[1].trim()); } catch { continue; }
    const queue = [data];
    while (queue.length) {
      const x = queue.shift();
      if (Array.isArray(x)) { queue.push(...x); continue; }
      if (!x || typeof x !== 'object') continue;
      if (x['@graph']) queue.push(x['@graph']);
      const types = [].concat(x['@type'] || []);
      const t = types.find((tt) => LD_PRIORITY.includes(tt));
      if (t) found.push({ type: t, data: x });
    }
  }
  found.sort((a, b) => LD_PRIORITY.indexOf(a.type) - LD_PRIORITY.indexOf(b.type));
  return found[0] || null;
}

export function parse(html, pageUrl) {
  const metas = {};
  for (const m of html.matchAll(/<meta\b[^>]*>/gi)) {
    const a = attrs(m[0]);
    const key = (a.property || a.name || a.itemprop || '').toLowerCase();
    const c = (a.content || '').trim();
    if (key && c && !(key in metas)) metas[key] = decodeEntities(c);
  }
  const meta = (...names) => { for (const n of names) if (metas[n]) return metas[n]; return ''; };
  const linkHref = (rel) => {
    for (const m of html.matchAll(/<link\b[^>]*>/gi)) {
      const a = attrs(m[0]);
      if ((a.rel || '').toLowerCase().split(/\s+/).includes(rel) && a.href) return a.href;
    }
    return '';
  };

  const ldHit = collectLd(html);
  let ld = ldHit?.data || {};
  let ldType = ldHit?.type || '';
  if ((ldType === 'TVSeason' || ldType === 'TVEpisode') && ld.partOfSeries?.name) {
    ld = { ...ld.partOfSeries, image: ld.partOfSeries.image || ld.image, description: ld.partOfSeries.description || ld.description };
    ldType = 'TVSeries';
  }

  const ogType = meta('og:type').toLowerCase();
  const ogTitle = meta('og:title', 'twitter:title');
  const docTitle = decodeEntities((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '');
  const rawTitle = (typeof ld.name === 'string' && ld.name) || ogTitle || docTitle;

  const seriesHints = ld.numberOfSeasons || ld.numberOfEpisodes || ld.episodeNumber || ld.episode || ld.containsSeason
    || /сезон|season|серии|episodes/i.test(`${typeof ld.name === 'string' ? ld.name : ''} ${ogTitle} ${docTitle}`);
  let kind = null;
  if (SERIES_TYPES.has(ldType) || /video\.(tv_show|tv_series|episode)/.test(ogType) || (ldType && seriesHints)) kind = 'series';
  else if (ldType === 'Movie' || ogType === 'video.movie') kind = 'movie';
  else {
    const hay = `${ogTitle} ${docTitle} ${meta('og:description', 'description')}`.toLowerCase();
    if (/сериал|series|tv show|сезон|season|мини-сериал/.test(hay)) kind = 'series';
    else if (/фильм|movie|\bfilm\b|мультфильм/.test(hay)) kind = 'movie';
  }

  const poster = absUrl(
    firstString(ld.image) || meta('og:image', 'og:image:url', 'og:image:secure_url', 'twitter:image', 'twitter:image:src')
      || linkHref('image_src'),
    pageUrl,
  );

  let description = (typeof ld.description === 'string' && ld.description) || meta('og:description', 'twitter:description', 'description');
  description = decodeEntities(description).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  if (description.length > 600) description = description.slice(0, 597).trimEnd() + '…';

  const year = findYear(ld.datePublished, ld.startDate, ld.dateCreated, ogTitle, docTitle);

  let genres = [].concat(ld.genre || []).filter((g) => typeof g === 'string');
  if (!genres.length) {
    const g = meta('video:tag', 'genre');
    if (g) genres = g.split(',');
  }
  const tags = [...new Set(genres.map((g) => decodeEntities(g).trim().toLowerCase()).filter(Boolean))].slice(0, 6);

  const canonical = absUrl(meta('og:url') || linkHref('canonical'), pageUrl);

  return { title: cleanTitle(rawTitle), kind, poster, description, year, tags, url: canonical || pageUrl };
}

export function looksBlocked(d) {
  return !d.title || /captcha|robot|робот|не бот|are you human|verify you are|access denied|forbidden|attention required|just a moment|доступ (ограничен|запрещ)|^ой!?$|^oops/i.test(d.title);
}

// Знаки препинания в конце — не часть ссылки, но закрывающую скобку оставляем,
// если в ссылке есть парная открывающая (…/Шерлок_(телесериал))
function trimUrl(u) {
  for (;;) {
    const t = u.replace(/[,.;:!?'"»]+$/, '');
    if (t.endsWith(')') && (t.match(/\(/g) || []).length < (t.match(/\)/g) || []).length) { u = t.slice(0, -1); continue; }
    return t;
  }
}

export function extractUrls(text) {
  const found = String(text || '').match(/https?:\/\/[^\s<>"'«»]+/gi) || [];
  const clean = found.map(trimUrl).map((u) => absUrl(u)).filter(Boolean);
  return [...new Set(clean)];
}
