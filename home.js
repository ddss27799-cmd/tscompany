/* Главная Quik: выбор приложения. Вход — логином и паролем или через Quik. */
const HOME_KEYS = ['chat', 'events', 'calendar', 'games', 'inventory', 'creator', 'market', 'invite', 'auth', 'tokens', 'support', 'quikid', 'panel'];
const H = { me: null };

function tileHTML(k) {
  const a = QAPPS[k];
  if (!a) return '';
  return `<a class="qa-tile" href="${a.href}">${qIcon(k, 44)}<span><b>${a.name}</b><small>${a.d}</small></span></a>`;
}

function paint() {
  const staff = !!H.me && (isTopRole(H.me.role) || H.me.role === 'admin');
  const xmas = document.documentElement.dataset.xmas === '1';
  const creator = !!H.me && H.me.role === 'creator';
  const keys = HOME_KEYS.filter(k => (k !== 'panel' || staff) && (k !== 'calendar' || xmas) && (k !== 'creator' || creator));
  const acc = H.me
    ? `<div class="home-acc">${avEl(H.me, 'sm')}<div><div class="nm">${esc(nameOf(H.me))}</div><div class="sub">@${esc(H.me.username)}</div></div></div>`
    : '';
  const login = H.me ? '' : `<div class="ev home-login">
      <h3 style="margin:0 0 4px">Войдите в Quik</h3>
      <p class="hint" style="text-align:left;padding:0 0 6px">Один аккаунт открывает все приложения.</p>
      ${loginOptionsHTML('home')}
    </div>`;
  $('#app').innerHTML = `<div class="page-wrap">
    <header class="topbar">
      <div class="hb">${MARK('hm')}Quik</div>
      ${acc}
    </header>
    <div class="page">
      <div class="home-hero"><h1>Приложения</h1><p>Выберите, что открыть</p></div>
      ${login}
      <div class="qa-grid home-grid">${keys.map(tileHTML).join('')}</div>
      ${H.me ? '<button class="sm-g" id="home-out">Выйти из аккаунта</button>' : ''}
    </div>
  </div>`;
}

async function init() {
  applyTheme();
  const { data: { session } } = await sb.auth.getSession();
  if (session) {
    H.me = (await sb.from('profiles').select('id,username,display_name,avatar,role').eq('id', session.user.id).maybeSingle()).data || null;
  }
  paint();
}

document.addEventListener('click', async e => {
  if (!e.target.closest('#home-out')) return;
  await sb.auth.signOut();
  H.me = null;
  paint();
});

window.addEventListener('quik-theme', () => paint());

init().catch(e => toast(ru(e)));
