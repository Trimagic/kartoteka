'use strict';

// Парсер метаданных страниц сериалов/фильмов.
// Источники по приоритету: JSON-LD (schema.org) → Open Graph / Twitter → <title> и <meta description>.

const Parser = (() => {
  const LD_PRIORITY = ['TVSeries', 'Movie', 'CreativeWorkSeries', 'TVSeason', 'TVEpisode', 'VideoObject'];
  const SERIES_TYPES = new Set(['TVSeries', 'CreativeWorkSeries', 'TVSeason', 'TVEpisode']);

  const MAX_BYTES = 3 * 1024 * 1024;
  const TIMEOUT_MS = 15000;

  function absUrl(u, base) {
    if (!u || typeof u !== 'string') return '';
    try {
      const x = new URL(u.trim(), base);
      return x.protocol === 'http:' || x.protocol === 'https:' ? x.href : '';
    } catch {
      return '';
    }
  }

  function decodeEntities(s) {
    if (!s || !/&[#\w]+;/.test(s)) return s || '';
    const t = document.createElement('textarea');
    t.innerHTML = s;
    return t.value;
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

  // «Во все тяжкие (сериал, 2008 – 2013) — смотреть онлайн | Кинопоиск» → «Во все тяжкие»
  function cleanTitle(t) {
    let s = decodeEntities(String(t || '')).replace(/\s+/g, ' ').trim();
    // Сначала убираем скобки с годом/типом — внутри них бывают тире («2010 – 2017»)
    s = s.replace(/\s*[([][^)\]]*(\d{4}|сериал|фильм|сезон|серии|series|season|film|movie|\btv\b|мини)[^)\]]*[)\]]/gi, '');
    s = s.split(/\s+[|—–·•]\s+|\s+-\s+/)[0];
    s = s.replace(/\s*(смотреть|watch)\s.*$/i, '');
    s = s.replace(/\s*[-–—:,]\s*$/, '');
    return s.trim().slice(0, 200);
  }

  function collectLd(doc) {
    const found = [];
    for (const s of doc.querySelectorAll('script[type="application/ld+json"]')) {
      let data;
      try { data = JSON.parse(s.textContent); } catch { continue; }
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

  function parse(html, pageUrl) {
    const doc = new DOMParser().parseFromString(html, 'text/html');
    const meta = (...names) => {
      for (const n of names) {
        const m = doc.querySelector(`meta[property="${n}"], meta[name="${n}"], meta[itemprop="${n}"]`);
        const c = m?.getAttribute('content')?.trim();
        if (c) return decodeEntities(c);
      }
      return '';
    };

    const ldHit = collectLd(doc);
    let ld = ldHit?.data || {};
    let ldType = ldHit?.type || '';
    // Для страницы сезона/серии берём сам сериал
    if ((ldType === 'TVSeason' || ldType === 'TVEpisode') && ld.partOfSeries?.name) {
      ld = { ...ld.partOfSeries, image: ld.partOfSeries.image || ld.image, description: ld.partOfSeries.description || ld.description };
      ldType = 'TVSeries';
    }

    const ogType = meta('og:type').toLowerCase();
    const ogTitle = meta('og:title', 'twitter:title');
    const docTitle = doc.querySelector('title')?.textContent || '';
    const rawTitle = (typeof ld.name === 'string' && ld.name) || ogTitle || docTitle;

    // Многие сайты помечают сериал как Movie — поэтому сначала ищем явные признаки сериала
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
        || doc.querySelector('link[rel="image_src"]')?.getAttribute('href') || '',
      pageUrl,
    );

    let description = (typeof ld.description === 'string' && ld.description) || meta('og:description', 'twitter:description', 'description');
    description = decodeEntities(description).replace(/\s+/g, ' ').trim();
    if (description.length > 600) description = description.slice(0, 597).trimEnd() + '…';

    const year = findYear(ld.datePublished, ld.startDate, ld.dateCreated, ogTitle, docTitle);

    let genres = [].concat(ld.genre || []).filter((g) => typeof g === 'string');
    if (!genres.length) {
      const g = meta('video:tag', 'genre');
      if (g) genres = g.split(',');
    }
    const tags = [...new Set(genres.map((g) => decodeEntities(g).trim().toLowerCase()).filter(Boolean))].slice(0, 6);

    const canonical = absUrl(meta('og:url') || doc.querySelector('link[rel="canonical"]')?.getAttribute('href') || '', pageUrl);

    return {
      title: cleanTitle(rawTitle),
      kind,
      poster,
      description,
      year,
      tags,
      url: canonical || pageUrl,
    };
  }

  async function fetchHtml(url) {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(url, { signal: ctrl.signal, credentials: 'include', redirect: 'follow' });
      if (!res.ok) throw new Error(`сайт ответил ${res.status}`);
      const type = res.headers.get('content-type') || '';
      if (type && !/html|xml/i.test(type)) throw new Error('по ссылке не веб-страница');
      const buf = (await res.arrayBuffer()).slice(0, MAX_BYTES);

      // Кодировка: из заголовка, иначе из <meta charset> (многие русские сайты — windows-1251)
      let cs = (type.match(/charset=["']?([\w-]+)/i) || [])[1];
      if (!cs) {
        const head = new TextDecoder('latin1').decode(buf.slice(0, 4096));
        cs = (head.match(/<meta[^>]+charset=["']?([\w-]+)/i) || [])[1];
      }
      let dec;
      try { dec = new TextDecoder(cs || 'utf-8'); } catch { dec = new TextDecoder('utf-8'); }
      return { html: dec.decode(buf), finalUrl: res.url || url };
    } catch (err) {
      if (err.name === 'AbortError') throw new Error('сайт не ответил за 15 секунд');
      if (err instanceof TypeError) throw new Error('не удалось открыть страницу');
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  async function fromUrl(url) {
    const { html, finalUrl } = await fetchHtml(url);
    const data = parse(html, finalUrl);
    // Оставляем ту ссылку, которую дал пользователь, если сайт не дал канонической
    if (!data.url) data.url = url;
    if (!data.title) throw new Error('не нашёл название на странице');
    return data;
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

  // Достаёт ссылки из произвольного текста (по одной на строку, через пробел, вперемешку с текстом)
  function extractUrls(text) {
    const found = String(text || '').match(/https?:\/\/[^\s<>"'«»]+/gi) || [];
    const clean = found.map(trimUrl).map((u) => absUrl(u)).filter(Boolean);
    return [...new Set(clean)];
  }

  return { parse, fromUrl, fetchHtml, extractUrls, cleanTitle, absUrl };
})();
