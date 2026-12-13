/* Новогодний календарь: адвент (окошко в день), задания (30 дней), подарки и NFT.
   Все проверки (дата, тема, один раз, шансы, награды) выполняются в функциях Supabase. */
const CAL = { st: null, theme: 'classic', coins: 0, advent: [], tasks: [], nfts: [], boxes: [], tab: 'advent', busy: false, loaded: false };

async function load() {
  const [s, boxes] = await Promise.all([
    val(sb.rpc('calendar_state')),
    val(sb.rpc('gift_boxes_list')),
  ]);
  CAL.st = s.start;
  CAL.theme = s.theme;
  CAL.coins = s.coins;
  CAL.advent = s.advent || [];
  CAL.tasks = s.tasks || [];
  CAL.nfts = s.nfts || [];
  CAL.boxes = boxes || [];
  paint();
}

function dateOf(day) {
  const d = new Date(CAL.st + 'T00:00:00');
  d.setDate(d.getDate() + day - 1);
  return d.toLocaleDateString('ru', { day: 'numeric', month: 'long' });
}

/* Сколько до следующего окошка: полночь по Москве (UTC+3, без перехода на летнее время) */
function untilNextText() {
  const day = 864e5;
  const msk = Date.now() + 3 * 3600e3;
  const next = (Math.floor(msk / day) + 1) * day - 3 * 3600e3;
  const ms = next - Date.now();
  return `${Math.floor(ms / 36e5)} ч ${Math.floor((ms % 36e5) / 6e4)} мин`;
}

function offHTML() {
  return `<div class="ev cal-off"><img class="cal-off-gift" src="gift-2d.png" alt="">
    <h3>Календарь ещё не открыт</h3>
    <p class="txt">Сейчас включена классическая тема. Календарь появится, когда Главный Овнер включит новогоднюю тему. У всех она включится сразу.</p></div>`;
}

/* Плитка-окошко: подарок 2D закрыт, при открытии становится серым */
function adventTile(a) {
  let cls = 'adv', mark = '', note = '', clickable = false;
  if (a.claimed) { cls += ' done'; mark = `+${a.reward}`; note = 'получено'; }
  else if (a.open_today) { cls += ' today'; mark = '✨'; note = 'открыть'; clickable = true; }
  else if (a.unlocked) { cls += ' missed'; mark = '—'; note = 'пропущено'; }
  else { cls += ' lock'; mark = '🔒'; note = dateOf(a.day); }
  return `<button class="${cls}" ${clickable ? `data-a="advent" data-d="${a.day}"` : 'disabled'} aria-label="Окошко ${a.day}">
    <b class="adv-n">${a.day}</b>
    <img class="adv-gift" src="gift-2d.png" alt="">
    <span class="adv-mark">${mark}</span>
    <small>${note}</small>
  </button>`;
}

function adventHTML() {
  const done = CAL.advent.filter(a => a.claimed).length;
  const todayOpen = CAL.advent.some(a => a.open_today && !a.claimed);
  const hint = todayOpen
    ? 'Сегодняшнее окошко ждёт. Нажмите на подарок.'
    : `Следующее окошко откроется через ${untilNextText()}.`;
  const hero = `<section class="cal-hero">
    <div class="cal-hero-in">
      <span class="kick">Декабрь · до Нового года</span>
      <h1>Новогодний календарь</h1>
      <p class="cal-count">До Нового года: <b>${xmasCountdown()}</b></p>
      <div class="xp-bar cal-bar"><i style="width:${(done / 30) * 100}%"></i></div>
      <p class="xp-note cal-note">Открыто ${done} из 30 · ${hint}</p>
    </div>
  </section>`;
  return `${hero}<div class="adv-grid">${CAL.advent.map(adventTile).join('')}</div>`;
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
  const done = CAL.tasks.filter(t => t.claimed).length;
  return `<div class="board">
    <div class="board-head"><b>Доска заданий</b><span>Выполнено ${done} из 30</span></div>
    <div class="xp-bar"><i style="width:${(done / 30) * 100}%"></i></div>
    ${CAL.tasks.map(taskCard).join('') || '<div class="hint">Заданий пока нет</div>'}
  </div>`;
}

function giftsHTML() {
  if (!CAL.boxes.length) return '<div class="hint">Подарков пока нет. Иногда их дарит администрация Quik.</div>';
  return CAL.boxes.map(b => `<div class="ev">
    <div class="task-top"><span>Подарок от администрации</span><span class="reward">${b.coins ? '+' + b.coins + ' монет · ' : ''}шанс ${(b.chance * 100).toFixed(1)}%</span></div>
    <h3>Шанс на NFT «${esc(b.title)}»</h3>
    <div class="foot"><span class="sp"></span><button class="btn" data-a="openbox" data-id="${b.id}">Открыть подарок</button></div>
  </div>`).join('');
}

function nftHTML() {
  if (!CAL.nfts.length) return '<div class="hint">NFT пока нет. Они выпадают за задания, подарки и в динозаврике.</div>';
  return `<div class="nft-grid">${CAL.nfts.map(n => {
    const img = NFT_IMG[n.key] || '';
    return `<div class="nft-card"><img src="${esc(img)}" alt=""><b>${esc(n.title)}</b><small>#${n.serial}</small></div>`;
  }).join('')}</div>`;
}

/* Окошко после открытия: подарок, награда и факт дня */
function factReveal(day, reward) {
  const f = xmasFactForDay(day);
  const d = document.createElement('div');
  d.className = 'rv fact-rv';
  d.innerHTML = `<div class="rv-card fact-card">
      <img class="fact-gift" src="gift-2d.png" alt="">
      <div class="kick">Окошко ${day} · +${reward} монет</div>
      <h2>${esc(f.title)}</h2>
      <p>${esc(f.text)}</p>
      <button class="btn" data-close="1">Супер</button>
    </div>`;
  d.addEventListener('click', e => { if (e.target === d || e.target.closest('[data-close]')) d.remove(); });
  document.body.appendChild(d);
}

function paint() {
  const xmas = CAL.theme === 'christmas';
  const tabs = [['advent', '🎁 Адвент'], ['tasks', '📜 Задания'], ['gifts', '🎲 Подарки'], ['nft', '🖼 NFT']]
    .map(([k, t]) => `<button class="tab-b ${CAL.tab === k ? 'on' : ''}" data-tab="${k}">${t}</button>`).join('');
  let body;
  if (!xmas) body = offHTML();
  else body = { advent: adventHTML, tasks: tasksHTML, gifts: giftsHTML, nft: nftHTML }[CAL.tab]();
  $('#app').innerHTML = `<div class="page-wrap cal-page">
    <header class="topbar">
      <a class="ib" href="index.html" title="В чаты">‹</a>
      <div class="brand">${qBrand('calendar')}Календарь</div>
      <div class="sp"></div>
      <a class="sm-g" href="inventory.html" style="text-decoration:none">🎒 Инвентарь</a>
      <a class="sm-g" href="games.html" style="text-decoration:none">🎮 Игры</a>
      <span class="sub">${COIN_IMG} ${CAL.coins}</span>
    </header>
    <div class="page"><div class="tabs">${xmas ? tabs : ''}</div>${body}</div>
  </div>`;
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
      const day = +el.dataset.d;
      const r = await val(sb.rpc('advent_claim', { p_day: day }));
      factReveal(day, r.reward);
    } else if (el.dataset.a === 'task') {
      const r = await val(sb.rpc('task_claim', { p_day: +el.dataset.d }));
      toast(`+${r.coins} монет`);
      if (r.nft) nftReveal(r.nft, r.serial);
    } else if (el.dataset.a === 'openbox') {
      const r = await val(sb.rpc('open_gift_box', { p_id: el.dataset.id }));
      if (r.nft) nftReveal(r.nft, r.serial);
      else toast(r.coins ? `+${r.coins} монет` : 'В этот раз без NFT');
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
  xmasSnow();
  /* Обновлять счётчики раз в минуту, без потери вкладки */
  setInterval(() => { if (CAL.theme === 'christmas') paint(); }, 60000);
}

init().catch(e => toast(ru(e)));
