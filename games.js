/* Раздел «Игры»: динозаврик и новогодняя игра */
const GAMES = [
  { href: 'dino.html', icon: '🦖', title: 'Динозаврик', text: 'Раннер с призами: каждые 1000 очков дают подарок, в подарках бывает NFT «Динозаврик».' },
  { href: 'ny.html', icon: '🎁', title: 'Новогодняя', text: 'Распаковывайте подарки, собирайте стикеры и открывайте призы. Лидерборд по открытым подаркам.' },
  { href: 'pt2.html', icon: '🛷', title: 'Новогодняя PT2', text: 'Ловите подарки и звёзды в санях. Очки и призы сохраняются на сервере.', gate: true },
];

function paint(loggedIn, pt2Open, isCreator) {
  const cards = GAMES.map(g => {
    const locked = g.gate && !pt2Open;
    const extra = g.gate ? (isCreator ? ' · вы Создатель' : '') : '';
    if (locked) return `<div class="game-card locked" aria-disabled="true">
      <span class="gi">${g.icon}</span>
      <span><b>${g.title} <span class="lock-tag">закрыта</span></b><small>Откроет Создатель.</small></span>
    </div>`;
    return `<a class="game-card" href="${g.href}">
      <span class="gi">${g.icon}</span>
      <span><b>${g.title}${extra}</b><small>${g.text}</small></span>
    </a>`;
  }).join('');
  $('#app').innerHTML = `<div class="page-wrap">
    <header class="topbar">
      <a class="ib" href="index.html" title="В чаты">‹</a>
      <div class="brand">${qBrand('games')}Игры</div>
    </header>
    <div class="page">
      ${loggedIn ? '' : `<div class="ev"><p class="txt">Войдите в аккаунт Quik, чтобы играть и попадать в лидерборд.</p></div>`}
      ${cards}
      <p class="hint" style="text-align:left">Игры и призы зависят от настроек Quik. Новогодняя игра переедет сюда насовсем 19 декабря, когда лидерборд заморозится.</p>
    </div>
  </div>`;
}

async function init() {
  applyTheme();
  const { data: { session } } = await sb.auth.getSession();
  let st = null;
  if (session) { try { st = await val(sb.rpc('pt2_state')); } catch (e) { st = null; } }
  paint(!!session, !!(st && st.available), !!(st && st.is_creator));
}
init().catch(e => toast(ru(e)));
