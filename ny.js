/* Новогодняя игра: распаковка подарков, стикеры, комбинации, глобальный лидерборд.
   Все проверки и шансы — на сервере (ny_unwrap, ny_leaderboard). */
const NY = { s: null, board: null, tab: 'play', last: null, busy: false };
const STICKERS = ['❄️', '🎄', '🎁', '⭐', '🔔', '🦌', '🧦', '🍪', '🕯️', '🧤', '🛷', '🎅'];

async function load() {
  NY.s = await val(sb.rpc('ny_state'));
}
async function loadBoard() {
  NY.board = await val(sb.rpc('ny_leaderboard', { p_limit: 50 }));
}

function rulesText(s) {
  return s.part === 1
    ? 'Соберите 5 одинаковых стикеров, и подарок открывается сам.'
    : 'Соберите 5 одинаковых стикеров или 5 разных. Подарок откроется сам.';
}

function playHTML(s) {
  const last = NY.last
    ? `<div class="ny-last">${STICKERS[NY.last.sticker - 1]}</div>`
    : '<div class="ny-last">✨</div>';
  let note = '';
  if (NY.last && NY.last.combo) {
    const kind = NY.last.combo === 'distinct' ? '5 разных стикеров' : '5 одинаковых стикеров';
    note = `<p class="ny-note">Комбинация из ${kind}! Подарок открыт${NY.last.gift && NY.last.gift.nft ? ' · выпал NFT' : ''}.</p>`;
  }
  const btnDisabled = s.unwraps_left <= 0 ? 'disabled' : '';
  return `<div class="ny-hero">
      <p class="hint" style="text-align:left">Часть ${s.part} · распаковок сегодня: осталось ${s.unwraps_left} из ${s.limit}</p>
      ${last}
      <button class="ny-gift" data-a="unwrap" ${btnDisabled}><img src="christmas-gift.png" alt="Подарок"></button>
      <p class="hint">${btnDisabled ? 'На сегодня распаковки закончились. Приходите завтра.' : 'Нажмите на подарок, чтобы распаковать'}</p>
      ${note}
      <p class="ny-rules">${rulesText(s)}</p>
    </div>`;
}

function albumHTML(s) {
  const cells = [];
  for (let i = 1; i <= s.types; i++) {
    const c = (s.counts && s.counts[i]) || 0;
    const dots = [0, 1, 2, 3, 4].map(k => `<i class="${k < c ? 'on' : ''}"></i>`).join('');
    cells.push(`<div class="ny-st"><div class="e">${STICKERS[i - 1]}</div><div class="d">${dots}</div><small>${c} из 5</small></div>`);
  }
  return `<p class="hint" style="text-align:left">${rulesText(s)} Всего открыто подарков: ${s.gifts}.</p>
    <div class="ny-album">${cells.join('')}</div>`;
}

function boardHTML(s) {
  const b = NY.board;
  const frozenNote = b && b.frozen
    ? '<p class="hint" style="text-align:left">Лидерборд заморожен 19 декабря. Итоги зафиксированы.</p>'
    : `<p class="hint" style="text-align:left">Глобальный лидерборд по открытым подаркам. Заморозится 19 декабря.</p>`;
  if (!b) return '<div class="hint">Загрузка...</div>';
  const rows = (b.rows || []).map((r, i) => `<div class="lb-row ${r.me ? 'me' : ''}">
      <span class="rk">${i + 1}</span>
      <span class="nm"><b>${esc(r.display_name || r.username)}</b><small>@${esc(r.username)}</small></span>
      <span class="gf">${r.gifts} 🎁</span></div>`).join('');
  return frozenNote + (rows || '<div class="hint">Пока никто не открыл подарок. Станьте первым!</div>');
}

function paint() {
  const s = NY.s;
  const tabs = [['play', '🎁 Распаковать'], ['album', '✨ Стикеры'], ['board', '🏆 Лидерборд']]
    .map(([k, t]) => `<button class="tab-b ${NY.tab === k ? 'on' : ''}" data-tab="${k}">${t}</button>`).join('');
  const body = NY.tab === 'play' ? playHTML(s) : NY.tab === 'album' ? albumHTML(s) : boardHTML(s);
  $('#app').innerHTML = `<div class="page-wrap">
    <header class="topbar">
      <a class="ib" href="games.html" title="Игры">‹</a>
      <div class="brand">${qBrand('games')}Новогодняя</div>
      <div class="sp"></div>
      <span class="sub">🎁 ${s.gifts} · 🪙 ${s.coins}</span>
    </header>
    <div class="page"><div class="tabs">${tabs}</div>${body}</div>
  </div>`;
}

document.addEventListener('click', async e => {
  const tab = e.target.closest('[data-tab]');
  if (tab) {
    NY.tab = tab.dataset.tab;
    if (NY.tab === 'board') { try { await loadBoard(); } catch (err) { toast(ru(err)); } }
    return paint();
  }
  const el = e.target.closest('[data-a="unwrap"]');
  if (!el || NY.busy) return;
  NY.busy = true;
  el.classList.add('shake');
  try {
    const r = await val(sb.rpc('ny_unwrap'));
    NY.last = r;
    if (r.gift && r.gift.nft) nftReveal(r.gift.nft, r.gift.serial);
    else if (r.combo) toast('Подарок открыт!');
    await load();
    paint();
  } catch (err) {
    toast(ru(err));
  } finally {
    NY.busy = false;
  }
});

async function init() {
  applyTheme();
  const { data: { session } } = await sb.auth.getSession();
  if (!session) {
    $('#app').innerHTML = loginGateHTML('ny', 'Новогодняя игра', 'Войдите в аккаунт Quik, чтобы играть и попадать в лидерборд.');
    return;
  }
  await load();
  paint();
}
init().catch(e => toast(ru(e)));
