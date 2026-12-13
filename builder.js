/* Конструктор ботов из блоков. Бета. Боты хранятся в Supabase (таблица bots, функции save_bot и delete_bot).
   Приветствие с кнопками, сообщение, код, страница. Кнопки и «дальше» соединяются линиями. */
(function () {
  'use strict';
  if (!QuikBeta.gate('builder')) return;

  const MAX_HTML = 300 * 1024;
  const TYPES = { greet: 'Приветствие', message: 'Сообщение', action: 'Код', page: 'Страница' };

  const $ = (s) => document.querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const uid = () => Math.random().toString(36).slice(2, 8);
  const newUuid = () => (crypto.randomUUID ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = crypto.getRandomValues(new Uint8Array(1))[0] & 15;
        return (c === 'x' ? r : (r & 3) | 8).toString(16);
      }));

  let bots = [];        // список своих ботов (строки из таблицы)
  let bot = null;       // редактируемый бот: { id, name, start, openPage, blocks }
  let preview = null;   // { msgs, rt, sb }
  let drag = null;
  let saveTimer = null;

  // ----- Supabase -----

  function fromRow(r) {
    return { id: r.id, name: r.name, start: r.start_block || null, openPage: r.open_page || null, blocks: r.blocks || {} };
  }

  async function init() {
    const { data: { session } } = await sb.auth.getSession();
    if (!session) {
      $('#app').innerHTML = `<div class="gate"><h2>Конструктор ботов <span class="beta-tag">BETA</span></h2>
        <p>Войдите в аккаунт, чтобы создавать и сохранять ботов.</p>
        <a class="sm-b" href="index.html">Войти</a></div>`;
      return;
    }
    await loadList();
  }

  async function loadList() {
    const { data, error } = await sb.from('bots')
      .select('id,name,updated_at,blocks').order('updated_at', { ascending: false });
    if (error) { setErr('Не удалось загрузить ботов: ' + error.message); bots = []; }
    else bots = data || [];
    renderList();
  }

  function scheduleSave() {
    if (!bot) return;
    status('Изменения…');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 700);
  }

  async function saveNow() {
    clearTimeout(saveTimer);
    saveTimer = null;
    if (!bot) return;
    const snap = JSON.parse(JSON.stringify(bot));
    status('Сохраняю…');
    const { error } = await sb.rpc('save_bot', {
      p_id: snap.id, p_name: snap.name, p_start: snap.start,
      p_open_page: snap.openPage, p_blocks: snap.blocks,
    });
    if (error) { status(''); setErr('Не сохранилось: ' + error.message); return; }
    setErr('');
    status('Сохранено ' + new Date().toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }));
    const row = { id: snap.id, name: snap.name, updated_at: new Date().toISOString(), blocks: snap.blocks };
    const i = bots.findIndex((x) => x.id === snap.id);
    if (i < 0) bots.unshift(row); else bots[i] = row;
  }

  async function flush() { if (saveTimer) await saveNow(); }

  const persist = () => scheduleSave();

  function status(msg) { const s = $('#status'); if (s) s.textContent = msg || ''; }
  function setErr(msg) { const e = $('#err'); if (e) e.textContent = msg || ''; }

  // ----- модель -----

  function newBot() {
    return { id: newUuid(), name: 'Новый бот', start: null, openPage: null, blocks: {} };
  }

  function addBlock(type) {
    const id = uid();
    const n = Object.keys(bot.blocks).length;
    bot.blocks[id] = {
      id, type,
      x: 20 + (n % 3) * 290,
      y: 20 + Math.floor(n / 3) * 230,
      text: '', code: '', html: '', next: '', buttons: [],
    };
    if (type === 'greet' && !bot.start) bot.start = id;
    persist();
    renderEditor();
  }

  function delBlock(id) {
    delete bot.blocks[id];
    Object.values(bot.blocks).forEach((b) => {
      (b.buttons || []).forEach((x) => { if (x.to === id) x.to = ''; });
      if (b.next === id) b.next = '';
    });
    if (bot.start === id) bot.start = null;
    persist();
    renderEditor();
  }

  function labelOf(id) {
    const b = bot.blocks[id];
    const hint = (b.text || b.code || (b.html ? 'страница' : '')).slice(0, 22);
    return `${TYPES[b.type]}${hint ? ': ' + hint : ''}`;
  }

  // ----- список ботов -----

  function renderList() {
    bot = null;
    $('#app').innerHTML = `
      <div class="topbar">
        <h2 class="ttl">Конструктор ботов <span class="beta-tag">BETA</span></h2>
        <button class="sm-b" data-act="new">+ Новый бот</button>
      </div>
      <p class="err" id="err"></p>
      <div class="bgrid">${bots.length ? bots.map((b) => `
        <div class="bcard">
          <b>${esc(b.name)}</b>
          <small>${Object.keys(b.blocks || {}).length} блоков · ${new Date(b.updated_at).toLocaleDateString('ru-RU')}</small>
          <div class="row">
            <button class="sm-b" data-act="edit" data-id="${b.id}">Открыть</button>
            <button class="sm-g" data-act="rm" data-id="${b.id}">Удалить</button>
          </div>
        </div>`).join('') : '<p class="muted">Пока нет ботов. Создайте первого.</p>'}
      </div>`;
  }

  // ----- редактор -----

  function blockHTML(b) {
    const head = `<div class="bh">
        <span class="bt">${TYPES[b.type]}</span>
        <span class="bact">
          <button data-act="start" data-id="${b.id}">${bot.start === b.id ? '★ старт' : '☆ старт'}</button>
          <button data-act="del" data-id="${b.id}">✕</button>
        </span>
      </div>
      <div class="in" data-in="${b.id}"></div>`;

    let body = '';
    if (b.type === 'greet' || b.type === 'message') {
      body += `<textarea data-k="text" data-id="${b.id}" rows="3" placeholder="Текст сообщения">${esc(b.text)}</textarea>`;
    }
    if (b.type === 'action') {
      body += `<textarea class="mono" data-k="code" data-id="${b.id}" rows="5" spellcheck="false" placeholder="bot.reply(текст, [{text, data}])">${esc(b.code)}</textarea>`;
    }
    if (b.type === 'page') {
      body += `<div class="hint">${b.html ? 'Страница: ' + Math.round(b.html.length / 1024) + ' КБ' : 'Страница не загружена'}</div>
        <label class="upl">Загрузить .html<input type="file" accept=".html,text/html" data-up="${b.id}" hidden></label>`;
    }

    const options = (sel) => `<option value="">${b.type === 'greet' ? '— не подключено —' : '— конец —'}</option>` +
      Object.keys(bot.blocks).filter((i) => i !== b.id)
        .map((i) => `<option value="${i}" ${sel === i ? 'selected' : ''}>${esc(labelOf(i))}</option>`).join('');

    if (b.type === 'greet') {
      body += (b.buttons || []).map((x, j) => `
        <div class="brow">
          <input data-bk="${b.id}:${j}" value="${esc(x.text)}" placeholder="Кнопка">
          <span class="arrow">→</span>
          <select data-bt="${b.id}:${j}">${options(x.to)}</select>
          <span class="port" data-port="${b.id}:${j}"></span>
          <button data-act="bdel" data-id="${b.id}" data-j="${j}">✕</button>
        </div>`).join('') +
        `<button class="sm-g" data-act="badd" data-id="${b.id}">+ кнопка</button>`;
    } else {
      body += `<div class="brow"><span class="arrow">дальше →</span>
        <select data-next="${b.id}">${options(b.next)}</select>
        <span class="port" data-port="${b.id}:n"></span></div>`;
    }

    return `<div class="blk" data-b="${b.id}" style="left:${b.x}px;top:${b.y}px">${head}${body}</div>`;
  }

  function renderEditor() {
    const blocks = Object.values(bot.blocks);
    const maxY = blocks.reduce((m, b) => Math.max(m, b.y), 0);
    $('#app').innerHTML = `
      <div class="topbar">
        <button class="sm-g" data-act="home">← Боты</button>
        <input id="bname" value="${esc(bot.name)}" maxlength="60" class="nm-in">
        <button class="sm-g" data-act="openpage">${bot.openPage ? 'Страница при открытии ✓ · убрать' : '+ Страница при открытии'}</button>
        <input type="file" id="openfile" accept=".html,text/html" hidden>
      </div>
      <div class="toolbar">
        <button class="sm-g" data-add="greet">+ Приветствие</button>
        <button class="sm-g" data-add="message">+ Сообщение</button>
        <button class="sm-g" data-add="action">+ Код</button>
        <button class="sm-g" data-add="page">+ Страница</button>
        <span class="sp"></span>
        <button class="sm-g" data-act="preview">▶ Проверить</button>
        <button class="sm-b" data-act="save">Сохранить</button>
      </div>
      <p class="err" id="err"></p>
      <p id="status"></p>
      <div class="cv" id="cv" style="min-height:${maxY + 260}px">
        <svg id="lines" class="lines"></svg>
        ${blocks.map(blockHTML).join('')}
      </div>
      <div id="pagewrap"></div>
      <div id="prev"></div>`;
    drawLines();
    renderPreview();
  }

  // Линии: кнопка (правый край порта) → блок (левый край входа)
  function drawLines() {
    const cv = $('#cv');
    const svg = $('#lines');
    if (!cv || !svg || !bot) return;
    const base = cv.getBoundingClientRect();
    const at = (el, side) => {
      const r = el.getBoundingClientRect();
      return {
        x: r.left - base.left + cv.scrollLeft + (side === 'r' ? r.width : 0),
        y: r.top - base.top + cv.scrollTop + r.height / 2,
      };
    };
    svg.setAttribute('width', cv.scrollWidth);
    svg.setAttribute('height', cv.scrollHeight);

    let paths = '';
    Object.values(bot.blocks).forEach((b) => {
      const links = b.type === 'greet'
        ? (b.buttons || []).map((x, j) => ({ port: `${b.id}:${j}`, to: x.to }))
        : (b.next ? [{ port: `${b.id}:n`, to: b.next }] : []);
      links.forEach((l) => {
        if (!l.to) return;
        const from = cv.querySelector(`[data-port="${l.port}"]`);
        const to = cv.querySelector(`[data-in="${l.to}"]`);
        if (!from || !to) return;
        const p1 = at(from, 'r');
        const p2 = at(to, 'l');
        const mx = (p1.x + p2.x) / 2;
        paths += `<path d="M${p1.x},${p1.y} C${mx},${p1.y} ${mx},${p2.y} ${p2.x},${p2.y}"/>`;
      });
    });
    svg.innerHTML = paths;
  }

  // ----- проверка бота -----

  function renderPreview() {
    const box = $('#prev');
    if (!box) return;
    if (!preview) { box.innerHTML = ''; return; }
    const msgs = preview.msgs.map((m, i) => `
      <div class="msg bot">${esc(m.text)}${(m.buttons || []).length
        ? `<div class="btns">${m.buttons.map((b, j) =>
            `<button data-act="pb" data-pb="${i}:${j}">${esc(b.text)}</button>`).join('')}</div>` : ''}</div>`).join('');
    box.innerHTML = `
      <div class="pvh"><b>Проверка бота</b><button class="sm-g" data-act="closepv">Закрыть</button></div>
      <div class="chat">${msgs || '<p class="hint">Здесь появятся ответы бота.</p>'}</div>`;
  }

  function startPreview() {
    closePreview();
    if (!bot.start) { setErr('Отметьте стартовый блок: ☆ старт у приветствия.'); return; }
    setErr('');
    const pv = { msgs: [] };
    const push = (m) => { pv.msgs.push({ text: m.text, buttons: m.buttons || [] }); renderPreview(); };
    pv.sb = createCodeBot('', push);
    pv.rt = BlockBot.createBlockBot(bot, {
      out: push,
      page: (html) => BlockBot.mountPage($('#pagewrap'), html),
      exec: (code) => pv.sb.exec(code),
    });
    preview = pv;
    pv.rt.start();
    renderPreview();
  }

  function closePreview() {
    if (preview) { preview.sb.destroy(); preview = null; }
    const pw = $('#pagewrap');
    if (pw) pw.innerHTML = '';
    renderPreview();
  }

  // ----- файлы -----

  function readFile(file, done) {
    if (!file) return;
    if (file.size > MAX_HTML) { setErr('Файл больше 300 КБ.'); return; }
    const r = new FileReader();
    r.onload = () => done(String(r.result));
    r.readAsText(file);
  }

  // ----- события -----

  document.addEventListener('click', async (e) => {
    const addBtn = e.target.closest('[data-add]');
    if (addBtn && bot) return addBlock(addBtn.dataset.add);

    const el = e.target.closest('[data-act]');
    if (!el) return;
    const a = el.dataset.act;
    const id = el.dataset.id;

    if (a === 'new') {
      bot = newBot();
      scheduleSave();
      return renderEditor();
    }
    if (a === 'edit') {
      const { data, error } = await sb.from('bots')
        .select('id,name,start_block,open_page,blocks').eq('id', id).single();
      if (error) return setErr('Не удалось открыть бота: ' + error.message);
      bot = fromRow(data);
      return renderEditor();
    }
    if (a === 'rm') {
      if (!confirm('Удалить бота? Это нельзя отменить.')) return;
      const { error } = await sb.rpc('delete_bot', { p_id: id });
      if (error) return setErr('Не удалилось: ' + error.message);
      bots = bots.filter((b) => b.id !== id);
      return renderList();
    }
    if (a === 'home') {
      await flush();
      closePreview();
      return loadList();
    }
    if (a === 'save') return saveNow();
    if (a === 'start') { bot.start = id; persist(); return renderEditor(); }
    if (a === 'del') return delBlock(id);
    if (a === 'badd') {
      bot.blocks[id].buttons.push({ text: 'Кнопка', to: '' });
      persist(); return renderEditor();
    }
    if (a === 'bdel') {
      bot.blocks[id].buttons.splice(Number(el.dataset.j), 1);
      persist(); return renderEditor();
    }
    if (a === 'openpage') {
      if (bot.openPage) { bot.openPage = null; persist(); return renderEditor(); }
      $('#openfile').click();
      return;
    }
    if (a === 'preview') return startPreview();
    if (a === 'closepv') return closePreview();
    if (a === 'pb') {
      const [i, j] = el.dataset.pb.split(':');
      const m = preview && preview.msgs[Number(i)];
      const b = m && m.buttons[Number(j)];
      if (b) {
        preview.msgs.push({ text: '→ ' + b.text, buttons: [] });
        preview.rt.press(b.data);
        renderPreview();
      }
    }
  });

  document.addEventListener('input', (e) => {
    const t = e.target;
    if (!bot) return;
    if (t.id === 'bname') { bot.name = t.value; return persist(); }
    if (t.dataset.k) { bot.blocks[t.dataset.id][t.dataset.k] = t.value; return persist(); }
    if (t.dataset.bk) {
      const [id, j] = t.dataset.bk.split(':');
      bot.blocks[id].buttons[Number(j)].text = t.value;
      return persist();
    }
  });

  document.addEventListener('change', (e) => {
    const t = e.target;
    if (!bot) return;
    if (t.id === 'openfile') {
      return readFile(t.files[0], (html) => { bot.openPage = html; persist(); renderEditor(); });
    }
    if (t.dataset.up) {
      return readFile(t.files[0], (html) => { bot.blocks[t.dataset.up].html = html; persist(); renderEditor(); });
    }
    if (t.dataset.next) { bot.blocks[t.dataset.next].next = t.value; persist(); return renderEditor(); }
    if (t.dataset.bt) {
      const [id, j] = t.dataset.bt.split(':');
      bot.blocks[id].buttons[Number(j)].to = t.value;
      persist(); return renderEditor();
    }
  });

  // Перетаскивание блоков за заголовок
  document.addEventListener('pointerdown', (e) => {
    const h = e.target.closest('.bh');
    if (!h || e.target.closest('button') || !bot) return;
    const el = h.closest('.blk');
    const b = bot.blocks[el.dataset.b];
    drag = { b, el, sx: e.clientX, sy: e.clientY, ox: b.x, oy: b.y };
  });
  document.addEventListener('pointermove', (e) => {
    if (!drag) return;
    drag.b.x = Math.max(0, drag.ox + e.clientX - drag.sx);
    drag.b.y = Math.max(0, drag.oy + e.clientY - drag.sy);
    drag.el.style.left = drag.b.x + 'px';
    drag.el.style.top = drag.b.y + 'px';
    drawLines();
  });
  document.addEventListener('pointerup', () => {
    if (drag) { persist(); drag = null; }
  });

  init();
})();
