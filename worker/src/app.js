// Telegram Mini App: одна страница, данные берёт из этого же API
import html from './app.html';
import { BG, POSTER } from './assets.js';

const esc = (s) => String(s).replace(/[^a-zA-Z0-9_]/g, '');

export function appPage(bot) {
  return html
    .replaceAll('__BG__', BG)
    .replaceAll('__POSTER__', POSTER)
    .replaceAll('__BOT__', esc(bot || ''));
}
