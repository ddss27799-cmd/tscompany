/* Запуск бота из блоков.
   Блоки:
   - greet   — приветствие с текстом и кнопками; каждая кнопка ведёт к блоку (to);
   - message — отправить сообщение, затем перейти к блоку next;
   - action  — выполнить код (в песочнице), затем перейти к блоку next;
   - page    — показать страницу (html) в песочнице, затем перейти к блоку next.
   При открытии бота можно показать страницу bot.openPage. */
(function (global) {
  'use strict';

  const MAX_DEPTH = 50;

  function createBlockBot(bot, hooks) {
    const blocks = bot.blocks || {};

    function run(id, depth) {
      if (!id || depth > MAX_DEPTH) return;
      const b = blocks[id];
      if (!b) return;

      if (b.type === 'greet' || b.type === 'message') {
        const buttons = b.type === 'greet'
          ? (b.buttons || []).filter((x) => x.to).map((x) => ({ text: x.text || 'Кнопка', data: x.to }))
          : [];
        hooks.out({ text: b.text || '', buttons });
        if (b.type === 'message' && b.next) run(b.next, depth + 1);
      } else if (b.type === 'action') {
        hooks.exec(b.code || '');
        if (b.next) run(b.next, depth + 1);
      } else if (b.type === 'page') {
        hooks.page(b.html || '');
        if (b.next) run(b.next, depth + 1);
      }
    }

    return {
      start() {
        if (bot.openPage) hooks.page(bot.openPage);
        run(bot.start, 0);
      },
      press(to) { run(to, 0); },
    };
  }

  // Страница из блока показывается с запретами: без форм, без своего origin,
  // без переходов на другие сайты. CSP не даёт странице ходить в сеть.
  const PAGE_CSP = "default-src 'none'; img-src data: blob:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; font-src data:; media-src data:";

  function pageDoc(html) {
    const meta = '<meta http-equiv="Content-Security-Policy" content="' + PAGE_CSP + '">';
    const s = String(html || '');
    if (/<head[^>]*>/i.test(s)) return s.replace(/<head[^>]*>/i, (m) => m + meta);
    return meta + s;
  }

  function mountPage(container, html) {
    if (!container) return;
    container.innerHTML = '';
    const frame = document.createElement('iframe');
    // Нет allow-same-origin, allow-forms, allow-popups и allow-top-navigation
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.setAttribute('title', 'Страница бота');
    frame.className = 'page-frame';
    frame.srcdoc = pageDoc(html);
    container.appendChild(frame);
  }

  global.BlockBot = { createBlockBot, mountPage, pageDoc };
})(window);
