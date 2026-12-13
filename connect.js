/* Войти через Quik. Два режима:
   1) ?app=КЛЮЧ — приложения Quik (чаты, динозаврик и т.д.). Аккаунт один на все приложения,
      поэтому после входа достаточно подтверждения и возврата на страницу, с которой пришли.
   2) ?c=CLIENT_ID — сторонний сайт. Сайт получает одноразовый код и меняет его на данные через свой сервер.
      Адрес возврата не регистрируется: кнопка передаёт r — страницу, с которой её нажали. */
const Q = new URLSearchParams(location.search);
const APP_KEY = (Q.get('app') || '').trim();
const CID = (Q.get('c') || '').trim(), ST = Q.get('s') || '';
const RAW_R = Q.get('r') || '';
const show = h => { $('#app').innerHTML = h };
let APP = null, ME = null, RETURN = '';

/* Адрес возврата: только https (или localhost для разработки). sameOriginOnly — только внутри Quik. */
function safeReturn(raw, sameOriginOnly) {
  if (!raw) return '';
  let u;
  try { u = new URL(raw); } catch (e) { return ''; } /* только полный адрес, без относительных */
  const local = u.protocol === 'http:' && /^(localhost|127\.0\.0\.1)$/.test(u.hostname);
  if (u.protocol !== 'https:' && !local) return '';
  if (sameOriginOnly && u.origin !== location.origin) return '';
  u.hash = '';
  return u.toString();
}

function frame(inner) {
  return `<div class="authwrap"><div class="card2 qcons">
    <div class="qcons-top">
      <div class="qcons-logo"><span class="qbtn-mark" style="width:44px;height:44px">${QMARK}</span></div>
      <div class="qcons-title">Войти через Quik</div>
    </div>
    ${inner}
    <div class="qcons-foot">Пароль Quik сайту не передаётся. Доступ можно отозвать в настройках Quik.</div>
  </div></div>`;
}

function errorView(title, text) {
  return show(frame(`<div class="qcons-body"><div class="qcons-h">${esc(title)}</div><p class="sub2">${esc(text)}</p>
    <a class="btn" style="display:block;text-align:center;text-decoration:none;margin-top:14px" href="index.html">В Quik</a></div>`));
}

function accountChip(p) {
  return `<div class="qcons-acc">${avEl(p, 'sm')}<div><div class="nm">${esc(nameOf(p))}</div><div class="sub">@${esc(p.username)}</div></div></div>`;
}

/* Вход логином и паролем прямо на этом экране (ничего не теряется: адрес возврата уже в ссылке) */
function loginView(note) {
  show(frame(`<div class="qcons-body">
    <p class="sub2" style="text-align:left;margin:0 0 12px">${esc(note)}</p>
    <input class="field-i" id="cl" placeholder="Логин" autocomplete="username" autocapitalize="off" autocorrect="off">
    <input class="field-i" id="cp" type="password" placeholder="Пароль" autocomplete="current-password">
    <div class="err" id="cerr"></div>
    <button class="btn" data-a="login">Войти</button>
    <p class="hint" style="text-align:center;padding:12px 0 0"><a href="index.html" style="color:#b59cff">Регистрация в Quik</a></p>
  </div>`));
}

/* Подтверждение входа: одна и та же верстка для приложений Quik и для сторонних сайтов */
function consentView() {
  const isApp = !!APP_KEY;
  const name = isApp ? appName(APP_KEY) : APP.name;
  const host = new URL(RETURN).host;
  const title = isApp
    ? `Открыть <b>${esc(name)}</b> под вашим аккаунтом Quik?`
    : `<b>${esc(name)}</b> хочет войти с вашим аккаунтом Quik`;
  const list = isApp
    ? '<li>Вход в «' + esc(name) + '» под вашим аккаунтом</li><li>Логин и имя. Пароль никуда не передаётся</li>'
    : '<li>Ваш логин и имя в Quik</li><li>Аватар, если вы его выбрали</li>';
  show(frame(`<div class="qcons-body">
    <div class="qcons-h">${title}</div>
    ${accountChip(ME)}
    <div class="qcons-sec">${isApp ? 'Будет открыто' : 'Сайт получит'}</div>
    <ul class="qcons-list">${list}</ul>
    <div class="qcons-sec">Вернуть вас на</div>
    <div class="qcons-host">${esc(host)}</div>
    <div class="qcons-btns">
      <button class="btn g" data-a="deny">Отказаться</button>
      <button class="btn" data-a="allow">Разрешить</button>
    </div>
  </div>`));
}

/* Возврат на адрес (state добавляем, чтобы сайт мог его сверить) */
function back(params) {
  const u = new URL(RETURN);
  Object.entries(params).forEach(([k, v]) => { if (v) u.searchParams.set(k, v) });
  if (ST) u.searchParams.set('state', ST);
  location.href = u.toString();
}

async function loadMe(id) {
  return (await val(sb.from('profiles').select('id,username,display_name,avatar').eq('id', id).maybeSingle())) || null;
}

async function init() {
  const { data: { session } } = await sb.auth.getSession();

  if (APP_KEY) {
    if (!/^[a-z]{2,20}$/.test(APP_KEY)) return errorView('Неверная ссылка', 'Такого приложения нет.');
    RETURN = safeReturn(RAW_R, true) || new URL('index.html', location.href).href;
    if (!session) return loginView(`Войдите, чтобы открыть «${appName(APP_KEY)}».`);
    ME = await loadMe(session.user.id);
    if (!ME) return errorView('Профиль не найден', 'Войдите в Quik ещё раз.');
    return consentView();
  }

  if (!/^[0-9a-f-]{36}$/i.test(CID))
    return errorView('Неверная ссылка', 'Ссылка не содержит приложения. Откройте вход со страницы сайта.');
  const rows = await val(sb.rpc('quik_app_info', { p_client: CID })).catch(() => null);
  if (!rows || !rows.length)
    return errorView('Приложение не найдено', 'Ссылка устарела или приложение удалено.');
  APP = rows[0];
  /* Сначала адрес, который передала кнопка. Старые приложения с зарегистрированным адресом — как раньше. */
  RETURN = safeReturn(RAW_R, false) || safeReturn(APP.redirect_uri, false);
  if (!RETURN)
    return errorView('Неизвестен адрес возврата', 'Откройте вход снова со страницы сайта, где стоит кнопка.');

  if (!session) return loginView(`Войдите в Quik, чтобы разрешить вход на «${APP.name}».`);
  ME = await loadMe(session.user.id);
  if (!ME) return errorView('Профиль не найден', 'Войдите в Quik ещё раз.');
  consentView();
}

document.addEventListener('click', async e => {
  const el = e.target.closest('[data-a]'); if (!el) return;
  const a = el.dataset.a;
  try {
    if (a === 'login') {
      const u = ($('#cl').value || '').trim(), p = $('#cp').value || '';
      if (!/^[a-zA-Z0-9_]{3,20}$/.test(u)) { $('#cerr').textContent = 'Логин: 3–20 латинских букв, цифр или _'; return }
      if (p.length < 6) { $('#cerr').textContent = 'Пароль минимум 6 символов'; return }
      el.disabled = true;
      const { error } = await sb.auth.signInWithPassword({ email: emailOf(u), password: p });
      if (error) { el.disabled = false; $('#cerr').textContent = ru(error); return }
      return init();
    }
    if (!ME || !RETURN) return;
    if (a === 'deny') {
      if (APP_KEY) return location.replace('home.html');
      return back({ error: 'access_denied' });
    }
    if (a === 'allow') {
      el.disabled = true;
      if (APP_KEY) return location.replace(RETURN);
      const code = await val(sb.rpc('approve_quik_login', { p_client: CID }));
      return back({ code });
    }
  } catch (err) { toast(ru(err)) }
});

init().catch(e => toast(ru(e)));
