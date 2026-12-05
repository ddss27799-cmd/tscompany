/* Новогодний календарь: адвент (окошко в день), календарь заданий (30 дней) и мои NFT.
   Все проверки (дата, тема, награды, шансы NFT) идут на сервере, в функциях Supabase. */
const CAL = { st: null, theme: 'classic', coins: 0, advent: [], tasks: [], nfts: [], tab: 'advent', busy: false, loaded: false };
const NFT_INFO = {
  gift: { title: 'Новогодний подарок', img: 'christmas-gift.png' },
  boy:  { title: 'Мальчик Q', img: 'christmas-boy.png' },
};
const TABS = [['advent', '🎁 Адвент'], ['tasks', '📜 Задания'], ['nft', '💎 Мои NFT']];

async function load() {
  const s = await val(sb.rpc('calendar_state'));
  CAL.st = s.start;
  CAL.theme = s.theme;
  CAL.coins = s.coins;
  CAL.advent = s.advent || [];
  CAL.tasks = s.tasks || [];
  CAL.nfts = s.nfts || [];
  paint();
}

function dateOf(day) {
  const d = new Date(CAL.st + 'T00:00:00');
  d.setDate(d.getDate() + day - 1);
  return d.toLocaleDateString('ru', { day: 'numeric', month: 'long' });
}

function offHTML() {
  return `<div class="ev"><h3>Календарь ещё не открыт</h3>
    <p class="txt">Сейчас включена классическая тема. Календарь появится, когда Главный Овнер включит новогоднюю тему. У всех она включится сразу.</p></div>`;
}

function adventTile(a) {
  let cls = 'adv', mark = '', note = '', clickable = false;
  if (a.claimed) { cls += ' done'; mark = `+${a.reward}`; note = '✓'; }
  else if (a.open_today) { cls += ' today'; mark = '🎁'; note = 'открыть'; clickable = true; }
  else if (a.unlocked) { cls += ' missed'; mark = '—'; note = 'пропущено'; }
  else { cls += ' lock'; mark = '🔒'; note = dateOf(a.day); }
  return `<button class="${cls}" ${clickable ? `data-a="advent" data-d="${a.day}"` : 'disabled'}>
    <b>${a.day}</b><span>${mark}</span><small>${note}</small></button>`;
}

function adventHTML() {
  if (CAL.theme !== 'christmas') return offHTML();
  const done = CAL.advent.filter(a => a.claimed).length;
  return `<p class="hint" style="text-align:left;padding:0 0 10px">Каждый день открывается одно окошко, и открыть его можно только в свой день. Открыто: ${done} из 30.</p>
    <div class="adv-grid">${CAL.advent.map(adventTile).join('')}</div>`;
}

function taskCard(t) {
  let action;
  if (t.claimed) action = '<span class="done-tag">✓ Награда получена</span>';
  else if (t.unlocked) action = `<button class="btn" data-a="task" data-d="${t.day}">Получить награду</button>`;
  else action = `<span class="hint">Откроется ${esc(dateOf(t.day))}</span>`;
  const link = t.link ? `<a class="sm-g" href="${esc(t.link)}" style="text-decoration:none">Перейти →</a>` : '';
  const bonus = t.day === 30 ? ' + NFT' : '';
  return `<div class="ev task ${t.claimed ? 'ok' : ''}">
    <div class="task-top"><span>День ${t.day}</span><span class="reward">+${t.coins} монет${bonus}</span></div>
    <h3>${esc(t.title)}</h3>
    <div class="txt">${esc(t.body)}</div>
    <div class="foot">${link}<span class="sp"></span>${action}</div>
  </div>`;
}

function tasksHTML() {
  if (CAL.theme !== 'christmas') return offHTML();
  return CAL.tasks.map(taskCard).join('') || '<div class="hint">Заданий пока нет</div>';
}

function nftHTML() {
  if (!CAL.nfts.length) return '<div class="hint">NFT пока нет. Они выпадают за выполнение заданий.</div>';
  return `<div class="nft-grid">${CAL.nfts.map(n => {
    const info = NFT_INFO[n.key] || { img: '' };
    return `<div class="nft-card"><img src="${esc(info.img)}" alt=""><b>${esc(n.title)}</b><small>#${n.serial}</small></div>`;
  }).join('')}</div>`;
}

function paint() {
  const tabs = TABS.map(([k, t]) => `<button class="tab-b ${CAL.tab === k ? 'on' : ''}" data-tab="${k}">${t}</button>`).join('');
  const body = CAL.tab === 'advent' ? adventHTML() : CAL.tab === 'tasks' ? tasksHTML() : nftHTML();
  $('#app').innerHTML = `<div class="page-wrap">
    <header class="topbar">
      <a class="ib" href="index.html" title="В чаты">‹</a>
      <div class="brand">${qBrand('calendar')}Календарь</div>
      <div class="sp"></div>
      <span class="sub">🪙 ${CAL.coins} монет</span>
    </header>
    <div class="page"><div class="tabs">${tabs}</div>${body}</div>
  </div>`;
}

function reveal(key, serial) {
  const info = NFT_INFO[key] || { title: 'NFT', img: '' };
  const d = document.createElement('div');
  d.className = 'rv';
  d.innerHTML = `<div class="rv-card">
    <img src="${esc(info.img)}" alt="">
    <h2>Вам выпал NFT!</h2>
    <p>${esc(info.title)} · #${serial}</p>
    <button class="btn" data-close="1">Супер</button></div>`;
  d.addEventListener('click', ev => {
    if (ev.target === d || ev.target.dataset.close) d.remove();
  });
  document.body.appendChild(d);
}

document.addEventListener('click', async e => {
  const tab = e.target.closest('[data-tab]');
  if (tab) { CAL.tab = tab.dataset.tab; return paint(); }
  const el = e.target.closest('[data-a]');
  if (!el || CAL.busy) return;
  CAL.busy = true;
  el.disabled = true;
  try {
    if (el.dataset.a === 'advent') {
      const r = await val(sb.rpc('advent_claim', { p_day: +el.dataset.d }));
      toast(`🎁 +${r.reward} монет`);
    } else if (el.dataset.a === 'task') {
      const r = await val(sb.rpc('task_claim', { p_day: +el.dataset.d }));
      toast(`+${r.coins} монет`);
      if (r.nft) reveal(r.nft, r.serial);
    }
    await load();
  } catch (err) {
    toast(ru(err));
  } finally {
    CAL.busy = false;
    if (el.isConnected) el.disabled = false;
  }
});

window.addEventListener('quik-theme', () => {
  if (CAL.loaded) load().catch(() => {});
});

async function init() {
  applyTheme();
  const { data: { session } } = await sb.auth.getSession();
  if (!session) {
    $('#app').innerHTML = loginGateHTML('calendar', 'Новогодний календарь', 'Войдите в аккаунт Quik, чтобы открыть календарь.');
    return;
  }
  CAL.loaded = true;
  await load();
}

init().catch(e => toast(ru(e)));
