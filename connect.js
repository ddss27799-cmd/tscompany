/* Войти через Quik для сторонних сайтов: экран согласия в стиле Google, сайт получает одноразовый код */
const Q = new URLSearchParams(location.search);
const CID = (Q.get('c') || '').trim(), ST = Q.get('s') || '';
const show = h => { $('#app').innerHTML = h };
let APP = null, ME = null;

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

function consentView() {
  let host = '';
  try { host = new URL(APP.redirect_uri).host; } catch (e) { host = ''; }
  return show(frame(`<div class="qcons-body">
    <div class="qcons-h"><b>${esc(APP.name)}</b> хочет войти с вашим аккаунтом Quik</div>
    ${accountChip(ME)}
    <div class="qcons-sec">Сайт получит</div>
    <ul class="qcons-list">
      <li>Ваш логин и имя в Quik</li>
      <li>Аватар, если вы его выбрали</li>
    </ul>
    <div class="qcons-sec">Вернуть вас на</div>
    <div class="qcons-host">${esc(host)}</div>
    <div class="qcons-btns">
      <button class="btn g" data-a="deny">Отказаться</button>
      <button class="btn" data-a="allow">Разрешить</button>
    </div>
  </div>`));
}

/* возврат на адрес, который зарегистрировал сайт (только он, без открытых редиректов) */
function back(params) {
  const u = new URL(APP.redirect_uri);
  Object.entries(params).forEach(([k, v]) => { if (v) u.searchParams.set(k, v) });
  if (ST) u.searchParams.set('state', ST);
  location.href = u.toString();
}

async function init() {
  if (!/^[0-9a-f-]{36}$/i.test(CID))
    return errorView('Неверная ссылка', 'Ссылка не содержит приложения. Откройте вход со страницы сайта.');

  const { data: { session } } = await sb.auth.getSession();
  if (!session) {
    const next = 'connect.html?c=' + encodeURIComponent(CID) + (ST ? '&s=' + encodeURIComponent(ST) : '');
    return location.replace('index.html?next=' + encodeURIComponent(next));
  }

  const rows = await val(sb.rpc('quik_app_info', { p_client: CID })).catch(() => null);
  if (!rows || !rows.length)
    return errorView('Приложение не найдено', 'Ссылка устарела или приложение удалено.');
  APP = rows[0];

  ME = (await val(sb.from('profiles').select('id,username,display_name,avatar').eq('id', session.user.id).maybeSingle())) || null;
  if (!ME) return errorView('Профиль не найден', 'Войдите в Quik ещё раз.');
  consentView();
}

document.addEventListener('click', async e => {
  const el = e.target.closest('[data-a]'); if (!el || !APP) return;
  try {
    if (el.dataset.a === 'deny') return back({ error: 'access_denied' });
    if (el.dataset.a === 'allow') {
      el.disabled = true;
      const code = await val(sb.rpc('approve_quik_login', { p_client: CID }));
      return back({ code });
    }
  } catch (err) { toast(ru(err)) }
});

init().catch(e => toast(ru(e)));
