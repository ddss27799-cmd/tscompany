/* Войти через Quik: регистрация своего сайта, готовая кнопка и код для вставки */
const A = { list: [], created: null, theme: 'light' };
const SN = {}; // тексты для копирования: ключ → строка

/* Кнопка для сайта пользователя. Состояние (state) создаётся заново при каждом открытии страницы. */
function buttonCode(id) {
  return `<!-- Кнопка «Войти через Quik». Скопируйте блок целиком. -->
<style>
  .qbtn{display:inline-flex;align-items:center;gap:10px;height:44px;padding:0 20px 0 6px;border-radius:999px;background:#fff;color:#1f1d2b;border:1px solid #dcd6ee;font:600 15px/1 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;text-decoration:none;box-shadow:0 1px 2px #0001;transition:box-shadow .2s}
  .qbtn:hover{box-shadow:0 4px 14px #7b61ff40}
  .qbtn-mark{width:32px;height:32px;border-radius:50%;background:linear-gradient(135deg,#7b61ff,#ff5fa2);display:grid;place-items:center}
  .qbtn-mark svg{width:60%;height:60%}
</style>
<a class="qbtn" id="quik-login" href="#">
  <span class="qbtn-mark"><svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="6" fill="none" stroke="#fff" stroke-width="2.6"/><path d="M15.5 15.5L20 20" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/></svg></span>
  Войти через Quik
</a>
<script>
  // Одноразовая строка против подделки ответа. Сервер сравнит её при возврате.
  var quikState = Array.from(crypto.getRandomValues(new Uint32Array(4))).map(function (n) { return n.toString(36); }).join('');
  sessionStorage.setItem('quik_state', quikState);
  document.getElementById('quik-login').href =
    '${siteBase()}connect.html?c=${id}&s=' + encodeURIComponent(quikState);
</script>`;
}

/* Сервер сайта (Node.js 18+). Секрет хранится только на сервере, в браузер не попадает. */
function serverCode(id) {
  return `// server.js — Node.js 18+ (fetch встроен)
// Секрет храните в переменных окружения, не в коде.
const SUPA_URL = '${SUPA_URL}';
const SUPA_KEY = '${SUPA_KEY}';
const CLIENT_ID = '${id}';
const CLIENT_SECRET = process.env.QUIK_CLIENT_SECRET;

// Вызывайте на адресе возврата: /quik-callback?code=...&state=...
// state сравните с тем, что сохранили в сессии при нажатии кнопки.
async function quikUser(code) {
  const r = await fetch(SUPA_URL + '/rest/v1/rpc/quik_verify_code', {
    method: 'POST',
    headers: { apikey: SUPA_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_client: CLIENT_ID, p_secret: CLIENT_SECRET, p_code: code }),
  });
  if (!r.ok) throw new Error('Вход не подтверждён');
  const rows = await r.json();
  return rows[0] || null; // user_id, username, display_name, avatar
}

// Пример: после успешного входа создайте сессию пользователя на своём сайте.
// const user = await quikUser(req.query.code);
// if (!user) return res.status(401).send('Вход не удался');`;
}

async function loadList() {
  A.list = (await val(sb.from('quik_apps').select('id,name,redirect_uri,created_at').order('created_at', { ascending: false }))) || [];
}

/* Превью кнопки в светлой или тёмной теме */
function previewHTML() {
  const dark = A.theme === 'dark';
  return `<div class="qbtn-prev ${dark ? 'dark' : ''}" style="margin:8px 0">
      <span class="qbtn ${dark ? 'dark' : ''}"><span class="qbtn-mark">${QMARK}</span>Войти через Quik</span>
    </div>
    <div class="seg" style="margin:4px 0 8px">
      <button class="${dark ? '' : 'on'}" data-a="theme" data-v="light">☀️ Светлая</button>
      <button class="${dark ? 'on' : ''}" data-a="theme" data-v="dark">🌙 Тёмная</button>
    </div>`;
}

function secretHTML() {
  if (!A.created) return '';
  return `<div class="ev"><h3>Секрет приложения «${esc(A.created.name)}»</h3>
    <p class="hint" style="text-align:left;padding:0 0 8px">Скопируйте секрет сейчас. Он показывается один раз и не хранится в открытом виде.</p>
    <div class="secret">client_id: ${esc(A.created.id)}</div><div style="height:8px"></div>
    <div class="secret">client_secret: ${esc(A.created.secret)}</div>
    <div class="foot" style="margin-top:10px"><button class="sm-b" data-a="copysecret">Скопировать секрет</button><span class="sp"></span><button class="sm-g" data-a="hidesecret">Готово</button></div></div>`;
}

function kitHTML(a) {
  SN[a.id + 'btn'] = buttonCode(a.id);
  SN[a.id + 'srv'] = serverCode(a.id);
  return `<details open style="margin-top:12px"><summary style="cursor:pointer;color:#b59cff">Кнопка и код для сайта</summary>
    <p class="hint" style="text-align:left;padding:8px 0 4px">1. Вставьте кнопку на свою страницу. Она выглядит как кнопка Google, в стиле Quik.</p>
    ${previewHTML()}
    <div class="copy-row"><button class="sm-b" data-a="copy" data-k="${a.id}btn">Скопировать кнопку</button></div>
    <pre class="snip">${esc(SN[a.id + 'btn'])}</pre>
    <p class="hint" style="text-align:left;padding:10px 0 4px">2. На сервере обменяйте код на данные пользователя. Секрет никогда не попадает в браузер.</p>
    <div class="copy-row"><button class="sm-b" data-a="copy" data-k="${a.id}srv">Скопировать серверный код</button></div>
    <pre class="snip">${esc(SN[a.id + 'srv'])}</pre>
  </details>`;
}

function appHTML(a) {
  return `<div class="ev"><h3>${esc(a.name)}</h3>
    <div class="when">Адрес возврата: ${esc(a.redirect_uri)}</div>
    <div class="secret">client_id: ${esc(a.id)}</div>
    <div class="foot" style="margin-top:10px"><button class="sm-g" data-a="rotate" data-id="${a.id}" data-n="${esc(a.name)}">Новый секрет</button><span class="sp"></span><button class="sm-g" data-a="delapp" data-id="${a.id}" style="color:#ff6b8a">Удалить</button></div>
    ${kitHTML(a)}
  </div>`;
}

function paint() {
  $('#app').innerHTML = `<div class="page-wrap"><header class="topbar"><a class="ib" href="index.html" title="В чаты">‹</a><div class="brand">${qBrand('quikid')}Войти через Quik</div><div class="sp"></div></header>
  <div class="page">
    <p class="hint" style="text-align:left;padding:0 0 6px">Подключите свой сайт. Пользователь нажмёт «Войти через Quik», подтвердит вход, и ваш сервер получит логин и имя. Пароли Quik сайту не передаются.</p>
    ${secretHTML()}
    <div class="sec" style="padding-left:0">Новое приложение</div>
    <label class="lbl">Название<input id="an" class="field-i" maxlength="60" placeholder="Например: Мой форум"></label>
    <label class="lbl">Адрес возврата<input id="ar" class="field-i" placeholder="https://myforum.example.com/quik-callback"></label>
    <p class="hint" style="text-align:left;padding:2px 0 8px">Только https:// (для разработки подойдёт http://localhost). Вернуть пользователя можно только на этот адрес.</p>
    <div style="height:6px"></div><button class="btn" data-a="create">Создать приложение</button>
    <div class="sec" style="padding-left:0">Мои приложения · ${A.list.length} из 5</div>
    ${A.list.map(appHTML).join('') || '<div class="hint">Пока нет приложений</div>'}
  </div></div>`;
}

async function refresh() { await loadList(); paint(); }

document.addEventListener('click', async e => {
  const el = e.target.closest('[data-a]'); if (!el) return;
  const a = el.dataset.a, id = el.dataset.id;
  try {
    if (a === 'create') {
      const name = ($('#an').value || '').trim(), redirect = ($('#ar').value || '').trim();
      const rows = await val(sb.rpc('create_quik_app', { p_name: name, p_redirect: redirect }));
      const r = rows[0];
      A.created = { id: r.client_id, secret: r.client_secret, name };
      toast('Приложение создано');
      return refresh();
    }
    if (a === 'rotate') {
      if (!confirm('Создать новый секрет? Старый перестанет работать сразу.')) return;
      const s = await val(sb.rpc('rotate_quik_secret', { p_client: id }));
      A.created = { id, secret: s, name: el.dataset.n };
      return paint();
    }
    if (a === 'delapp') {
      if (!confirm('Удалить приложение? Вход через Quik на его сайте перестанет работать.')) return;
      await val(sb.from('quik_apps').delete().eq('id', id));
      A.created = null; toast('Приложение удалено');
      return refresh();
    }
    if (a === 'copy') {
      await navigator.clipboard.writeText(SN[el.dataset.k]);
      return toast('Скопировано');
    }
    if (a === 'copysecret') { await navigator.clipboard.writeText(A.created.secret); return toast('Секрет скопирован'); }
    if (a === 'hidesecret') { A.created = null; return paint(); }
    if (a === 'theme') { A.theme = el.dataset.v; return paint(); }
  } catch (err) { toast(ru(err)); }
});

async function init() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) { location.replace('index.html?next=' + encodeURIComponent('apps.html')); return; }
  await loadList(); paint();
}
init().catch(e => toast(ru(e)));
