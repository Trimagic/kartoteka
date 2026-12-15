'use strict';

// Сюда сервер возвращает пользователя после входа через Telegram:
//   chrome-extension://<id>/auth.html#token=…&api=https://…   или   #error=…&api=…
// Страница сохраняет токен, а само подключение (объединение картотек и синхронизацию)
// завершает окно расширения при следующем открытии.

const LOGIN_TTL = 15 * 60 * 1000; // вход должен быть начат из расширения не раньше 15 минут назад

const $ = (s) => document.querySelector(s);
const show = (title, text, icon) => {
  $('#title').textContent = title;
  $('#text').textContent = text;
  if (icon) { $('#icon').removeAttribute('style'); $('#icon').replaceChildren(window.icon(icon, 28)); }
};

async function closeSoon(ms) {
  setTimeout(async () => {
    try {
      const tab = await chrome.tabs.getCurrent();
      if (tab?.id) await chrome.tabs.remove(tab.id);
    } catch { /* закрыть не вышло — пользователь закроет сам */ }
  }, ms);
}

(async () => {
  const p = new URLSearchParams(location.hash.slice(1));
  history.replaceState(null, '', location.pathname); // убираем токен из адресной строки

  const { loginStarted } = await chrome.storage.local.get('loginStarted');
  await chrome.storage.local.remove('loginStarted');
  const api = (p.get('api') || '').replace(/\/+$/, '');

  // Принимаем вход только если его только что начали из расширения и с того же сервера.
  // Иначе чужой сайт мог бы подсунуть свой токен или свой сервер.
  if (!loginStarted || Date.now() - loginStarted.at > LOGIN_TTL || loginStarted.api !== api) {
    show('Вход не принят', 'Начните вход из расширения: иконка «Картотеки» → кнопка профиля → «Войти через Telegram».', 'alert');
    return;
  }

  if (p.get('error')) {
    show('Не получилось войти', p.get('error'), 'alert');
    return;
  }

  const token = p.get('token');
  if (!token) {
    show('Не получилось войти', 'Сервер не вернул данные входа. Попробуйте ещё раз.', 'alert');
    return;
  }

  await chrome.storage.local.set({ pendingLogin: { url: api, token, at: Date.now() } });

  let name = '';
  try {
    const res = await fetch(api + '/me', { headers: { Authorization: 'Bearer ' + token } });
    const data = await res.json();
    name = data.user?.name || '';
    if (data.user?.photo) {
      const img = document.createElement('img');
      img.src = data.user.photo;
      img.referrerPolicy = 'no-referrer';
      img.alt = '';
      img.onerror = () => { $('#icon').textContent = (name || '✓').charAt(0); };
      $('#icon').removeAttribute('style'); // фото — в круге, как аватар
      $('#icon').replaceChildren(img);
    } else if (name) {
      $('#icon').removeAttribute('style');
      $('#icon').textContent = name.charAt(0).toUpperCase();
    }
  } catch { /* имя не обязательно */ }

  show(name ? `Привет, ${name.split(' ')[0]}!` : 'Вы вошли',
    'Вход выполнен. Откройте расширение «Картотека» — ваша картотека подтянется. Эта вкладка закроется сама.');
  closeSoon(3500);
})();
