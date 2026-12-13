/* Бот из кода. Код пользователя выполняется в песочнице:
   - iframe без allow-same-origin: нет доступа к cookies, localStorage и DOM страницы Quik;
   - CSP запрещает любые запросы в сеть (default-src 'none');
   - наружу код может отправить только ответ с текстом и кнопками. */
(function (global) {
  'use strict';

  const SANDBOX = `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval'">
</head><body><script>
(function () {
  const textHandlers = [];
  const commandHandlers = {};
  const bot = {
    onText: function (fn) { textHandlers.push(fn); },
    onCommand: function (cmd, fn) { commandHandlers[String(cmd).toLowerCase()] = fn; },
    reply: function (text, buttons) {
      parent.postMessage({
        type: 'reply',
        text: String(text),
        buttons: (buttons || []).map(function (b) { return { text: String(b.text), data: String(b.data) }; })
      }, '*');
    }
  };
  function fail(err) {
    parent.postMessage({ type: 'error', message: String((err && err.message) || err) }, '*');
  }
  window.addEventListener('message', async function (e) {
    const m = e.data || {};
    try {
      if (m.type === 'init') {
        new Function('bot', m.code)(bot);
      } else if (m.type === 'exec') {
        new Function('bot', m.code)(bot);
      } else if (m.type === 'msg') {
        const cmd = commandHandlers[String(m.text).toLowerCase()];
        if (cmd) { await cmd(m.text, m.callback); return; }
        for (const h of textHandlers) await h(m.text, m.callback);
      }
    } catch (err) { fail(err); }
  });
})();
<\/script></body></html>`;

  function createCodeBot(code, out) {
    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.setAttribute('title', 'bot-sandbox');
    frame.style.display = 'none';
    frame.srcdoc = SANDBOX;

    let ready = false;
    const queue = [];

    function post(msg) { frame.contentWindow.postMessage(msg, '*'); }

    function onMessage(e) {
      if (e.source !== frame.contentWindow) return;
      const m = e.data || {};
      if (m.type === 'reply') out({ text: m.text, buttons: m.buttons || [] });
      else if (m.type === 'error') out({ text: 'Ошибка в коде бота: ' + m.message, buttons: [] });
    }

    window.addEventListener('message', onMessage);
    frame.addEventListener('load', function () {
      post({ type: 'init', code: String(code) });
      ready = true;
      while (queue.length) post(queue.shift());
    });
    document.body.appendChild(frame);

    return {
      exec: function (code) {
        const msg = { type: 'exec', code: String(code) };
        if (ready) post(msg); else queue.push(msg);
      },
      send: function (text, callback) {
        const msg = { type: 'msg', text: String(text), callback: callback };
        if (ready) post(msg); else queue.push(msg);
      },
      destroy: function () {
        window.removeEventListener('message', onMessage);
        frame.remove();
      },
    };
  }

  global.createCodeBot = createCodeBot;
})(window);
