/* Магазин Quik: боты и расширения. Создание через конструктор или код.
   Данные хранятся локально (localStorage этой страницы). */
(function () {
  'use strict';
  if (!QuikBeta.gate('store')) return;

  const KEY = 'quik_store_v1';
  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const DEFAULT_RULES = '/start = Привет! Напишите «меню», чтобы выбрать.\nменю, помощь = @main\nцена, стоимость = Тариф стоит 0 ₽.';
  const DEFAULT_STEPS = 'main | Что вас интересует? | Часы работы>hours; Контакты>contacts\nhours | Работаем с 9:00 до 18:00. |\ncontacts | Напишите нам на support@example.com. |';
  const DEFAULT_CODE = `// Доступно: bot.onText(fn), bot.onCommand('/cmd', fn), bot.reply(текст, [{text, data}])
// fn(text, data): data приходит, если нажата кнопка
bot.onCommand('/start', () => bot.reply('Привет! Выберите действие:', [{ text: 'Помощь', data: 'help' }]));
bot.onText((text, data) => {
  if (data === 'help') bot.reply('Напишите «цена», чтобы узнать стоимость.');
  else if (text.toLowerCase().includes('цена')) bot.reply('Стоимость: 0 ₽.');
});`;

  function load() {
    try { return JSON.parse(localStorage.getItem(KEY)) || { items: [] }; }
    catch (e) { return { items: [] }; }
  }
  function save() { localStorage.setItem(KEY, JSON.stringify(db)); }

  let db = load();
  let state = {
    tab: 'bot',
    view: 'list',           // list | create | run
    err: '',
    msgs: [],
    runId: null,
    form: { type: 'bot', mode: 'constructor', title: '', description: '', rules: DEFAULT_RULES, steps: DEFAULT_STEPS, code: DEFAULT_CODE },
  };
  let runtime = null;

  // ----- разбор конструктора -----

  function splitKw(s) {
    return s.split(',').map((x) => x.trim().toLowerCase()).filter(Boolean);
  }

  // Строки правил: "слова = ответ", "/команда = ответ", "слова = @main"
  // Строки сценария: "id | текст шага | Кнопка>next; Кнопка>next"
  function parseConfig(f) {
    const commands = {};
    const rules = [];
    for (const raw of String(f.rules || '').split('\n')) {
      const line = raw.trim();
      const i = line.indexOf('=');
      if (i < 0) continue;
      const left = line.slice(0, i).trim();
      const right = line.slice(i + 1).trim();
      if (!left || !right) continue;
      if (left.startsWith('/')) commands[left.toLowerCase()] = right;
      else if (right.startsWith('@')) rules.push({ keywords: splitKw(left), flow: right.slice(1).trim() });
      else rules.push({ keywords: splitKw(left), reply: right });
    }

    const steps = {};
    let start = null;
    for (const raw of String(f.steps || '').split('\n')) {
      const parts = raw.split('|').map((s) => s.trim());
      if (parts.length < 2 || !parts[0] || !parts[1]) continue;
      const buttons = (parts[2] || '').split(';').map((s) => s.trim()).filter(Boolean)
        .map((s) => {
          const j = s.lastIndexOf('>');
          return j < 0 ? null : { text: s.slice(0, j).trim(), next: s.slice(j + 1).trim() };
        })
        .filter((b) => b && b.text && b.next);
      steps[parts[0]] = { text: parts[1], buttons };
      if (!start) start = parts[0];
    }
    const flows = start ? { main: { start, steps } } : {};
    return { commands, rules, flows };
  }

  // ----- отрисовка -----

  function card(it) {
    const badge = it.mode === 'code' ? 'Код' : 'Конструктор';
    const action = it.type === 'bot'
      ? `<button data-act="open" data-id="${esc(it.id)}">Открыть</button>`
      : `<button class="${it.installed ? '' : 'primary'}" data-act="install" data-id="${esc(it.id)}">${it.installed ? 'Установлено · убрать' : 'Установить'}</button>`;
    return `<div class="card">
      <span class="badge">${badge}</span>
      <h3>${esc(it.title)}</h3>
      <p class="muted">${esc(it.description || '')}</p>
      <div class="row">${action}<button class="danger" data-act="del" data-id="${esc(it.id)}">Удалить</button></div>
    </div>`;
  }

  function renderList() {
    const items = db.items.filter((i) => i.type === state.tab);
    const tabs = `<div class="tabs">
      <button class="${state.tab === 'bot' ? 'on' : ''}" data-act="tab" data-v="bot">Боты</button>
      <button class="${state.tab === 'extension' ? 'on' : ''}" data-act="tab" data-v="extension">Расширения</button>
      <span style="flex:1"></span>
      <button class="primary" data-act="new">+ Создать</button>
    </div>`;
    const body = items.length
      ? `<div class="grid">${items.map(card).join('')}</div>`
      : '<p class="muted">Пока пусто. Создайте первый.</p>';
    return `<h1>Магазин Quik</h1>${tabs}${body}`;
  }

  function renderCreate() {
    const f = state.form;
    const seg = (k, opts) => `<div class="seg">${opts.map(([v, t]) =>
      `<button class="${f[k] === v ? 'on' : ''}" data-act="set" data-k="${k}" data-v="${v}">${t}</button>`).join('')}</div>`;

    const editor = f.mode === 'code'
      ? `<label>Код бота</label>
         <textarea data-f="code" rows="14" spellcheck="false">${esc(f.code)}</textarea>
         <p class="hint">bot.onText(fn) — каждое сообщение. bot.onCommand('/cmd', fn) — команда. bot.reply(текст, [{text, data}]) — ответ с кнопками. Код работает в песочнице без доступа к Quik.</p>`
      : `<label>Ответы и команды (по одной строке)</label>
         <textarea data-f="rules" rows="5" spellcheck="false">${esc(f.rules)}</textarea>
         <p class="hint">слово1, слово2 = текст ответа
/команда = текст ответа
слово = @main  (запустить сценарий)</p>
         <label>Сценарий с кнопками (по одному шагу в строке)</label>
         <textarea data-f="steps" rows="5" spellcheck="false">${esc(f.steps)}</textarea>
         <p class="hint">id | текст шага | Кнопка>id_следующего_шага; Кнопка2>id
Шаг без кнопок завершает сценарий. Первый шаг — стартовый.</p>`;

    return `<h1>Создать</h1>
      <label>Что создаём</label>
      ${seg('type', [['bot', 'Бот'], ['extension', 'Расширение']])}
      <label>Способ</label>
      ${seg('mode', [['constructor', 'Конструктор'], ['code', 'Код']])}
      <label>Название</label>
      <input data-f="title" value="${esc(f.title)}" maxlength="60">
      <label>Описание</label>
      <input data-f="description" value="${esc(f.description)}" maxlength="200">
      ${editor}
      <p class="err">${esc(state.err)}</p>
      <div class="row"><button class="primary" data-act="save">Сохранить</button><button data-act="back">Отмена</button></div>`;
  }

  function renderRun() {
    const it = db.items.find((x) => x.id === state.runId);
    const msgs = state.msgs.map((m, i) => {
      if (m.from === 'me') return `<div class="msg me">${esc(m.text)}</div>`;
      const btns = (m.buttons || []).length
        ? `<div class="btns">${m.buttons.map((b, j) =>
            `<button data-act="btn" data-i="${i}" data-j="${j}">${esc(b.text)}</button>`).join('')}</div>`
        : '';
      return `<div class="msg bot">${esc(m.text)}${btns}</div>`;
    }).join('');
    return `<div class="row"><button data-act="back">← Назад</button><h2 style="margin:0">${esc(it ? it.title : '')}</h2></div>
      <div class="chat" id="chat">${msgs}</div>
      <form class="send" id="sendForm"><input id="msgIn" placeholder="Напишите сообщение" autocomplete="off"><button class="primary">Отправить</button></form>`;
  }

  function render() {
    const app = $('#app');
    if (state.view === 'create') app.innerHTML = renderCreate();
    else if (state.view === 'run') app.innerHTML = renderRun();
    else app.innerHTML = renderList();
    const chat = $('#chat');
    if (chat) chat.scrollTop = chat.scrollHeight;
  }

  // ----- действия -----

  function saveItem() {
    const f = state.form;
    const title = f.title.trim();
    if (!title) { state.err = 'Введите название.'; return render(); }

    const item = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
      type: f.type,
      mode: f.mode,
      title,
      description: f.description.trim(),
      installed: false,
      created: Date.now(),
    };

    if (f.mode === 'code') {
      if (!f.code.trim()) { state.err = 'Напишите код бота.'; return render(); }
      item.code = f.code;
    } else {
      const cfg = parseConfig(f);
      if (!Object.keys(cfg.flows).length && !cfg.rules.length && !Object.keys(cfg.commands).length) {
        state.err = 'Добавьте хотя бы одно правило, команду или шаг сценария.';
        return render();
      }
      item.config = cfg;
    }

    db.items.push(item);
    save();
    state.tab = f.type;
    state.view = 'list';
    state.err = '';
    render();
  }

  function openItem(id) {
    const it = db.items.find((x) => x.id === id);
    if (!it) return;
    if (runtime && runtime.destroy) runtime.destroy();

    state.view = 'run';
    state.runId = id;
    state.msgs = [];

    const out = (m) => {
      state.msgs.push({
        from: 'bot',
        text: m.text,
        buttons: (m.buttons || []).map((b) => ({
          text: b.text,
          data: b.next !== undefined ? b.next : b.data,
        })),
      });
      render();
    };

    if (it.mode === 'code') {
      runtime = createCodeBot(it.code, out);
    } else {
      const eng = BotEngine.createBot(it.config);
      runtime = { send: (t, cb) => eng.handle(out, 'me', t, cb), destroy() {} };
    }
    runtime.send('/start');
    render();
  }

  function userSend(text, callback) {
    const t = String(text || '').trim();
    if (!t || !runtime) return;
    state.msgs.push({ from: 'me', text: t });
    runtime.send(t, callback);
    render();
  }

  // ----- обработчики -----

  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const a = el.dataset.act;

    if (a === 'tab') { state.tab = el.dataset.v; state.view = 'list'; }
    else if (a === 'new') { state.view = 'create'; state.err = ''; }
    else if (a === 'back') {
      if (runtime && runtime.destroy) runtime.destroy();
      runtime = null;
      state.view = 'list';
    }
    else if (a === 'set') { state.form[el.dataset.k] = el.dataset.v; }
    else if (a === 'save') return saveItem();
    else if (a === 'open') return openItem(el.dataset.id);
    else if (a === 'del') {
      if (!confirm('Удалить?')) return;
      db.items = db.items.filter((x) => x.id !== el.dataset.id);
      save();
    }
    else if (a === 'install') {
      const it = db.items.find((x) => x.id === el.dataset.id);
      if (it) { it.installed = !it.installed; save(); }
    }
    else if (a === 'btn') {
      const m = state.msgs[Number(el.dataset.i)];
      const b = m && m.buttons[Number(el.dataset.j)];
      if (b) return userSend(b.text, b.data);
    }
    render();
  });

  document.addEventListener('input', (e) => {
    const k = e.target.dataset && e.target.dataset.f;
    if (k) state.form[k] = e.target.value;
  });

  document.addEventListener('submit', (e) => {
    if (e.target.id !== 'sendForm') return;
    e.preventDefault();
    userSend($('#msgIn').value);
  });

  render();
})();
