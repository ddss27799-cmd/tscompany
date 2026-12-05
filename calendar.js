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
  return `<div class="ev"><h3>Календарь ещё не открыт</h3>
    <p class="txt">Сейчас включена классическая тема. Календарь появится, когда Главный Овнер включит новогоднюю тему. У всех она включится сразу.</p></div>`;
}

function adventTile(a) {
  let cls = 'adv', mark = '', note = '', clickable = false;
  if (a.claimed) { cls += ' done'; mark = `+${a.reward}`; note = 'получено'; }
  else if (a.open_today) { cls += ' today'; mark = '🎁'; note = 'открыть'; clickable = true; }
  else if (a.unlocked) { cls += ' missed'; mark = '—'; note = 'пропущено'; }
  else { cls += ' lock'; mark = '🔒'; note = dateOf(a.day); }
  return `<button class="${cls}" ${clickable ? `data-a="advent" data-d="${a.day}"` : 'disabled'}>
    <b>${a.day}</b><span>${mark}</span><small>${note}</small></button>`;
}

function adventHTML() {
  if (CAL.theme !== 'christmas') return offHTML();
  const done = CAL.advent.filter(a => a.claimed).length;
  const todayOpen = CAL.advent.some(a => a.open_today && !a.claimed);
  const hint = todayOpen
    ? 'Сегодняшнее окошко ждёт. Нажмите на него.'
    : `Следующее окошко откроется через ${untilNextText()}.`;
  return `<div class="xp-bar"><i style="width:${(done / 30) * 100}%"></i></div>
    <p class="xp-note">Открыто ${done} из 30 · ${hint}</p>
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
  const done = CAL.tasks.filter(t => t.claimed).length;
  return `<div class="xp-bar"><i style="width:${(done / 30) * 100}%"></i></div>
    <p class="xp-note">Выполнено ${done} из 30</p>` + (CAL.tasks.map(taskCard).join('') || '<div class="hint">Заданий пока нет</div>');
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

function paint() {
  const tabs = [['advent', '🎁 Адвент'], ['tasks', '📜 Задания'], ['gifts', `🎀 Подарки${CAL.boxes.length ? ' · ' + CAL.boxes.length : ''}`], ['nft', '💎 NFT']]
    .map(([k, t]) => `<button class="tab-b ${CAL.tab === k ? 'on' : ''}" data-tab="${k}">${t}</button>`).join('');
  const body = { advent: adventHTML, tasks: tasksHTML, gifts: giftsHTML, nft: nftHTML }[CAL.tab]();
  $('#app').innerHTML = `<div class="page-wrap">
    <header class="topbar">
      <a class="ib" href="index.html" title="В чаты">‹</a>
      <div class="brand">${qBrand('calendar')}Календарь</div>
      <div class="sp"></div>
      <a class="sm-g" href="games.html" style="text-decoration:none">🎮 Игры</a>
      <span class="sub">🪙 ${CAL.coins}</span>
    </header>
    <div class="page"><div class="tabs">${tabs}</div>${body}</div>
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
      const r = await val(sb.rpc('advent_claim', { p_day: +el.dataset.d }));
      toast(`🎁 +${r.reward} монет`);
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
  /* Обновлять счётчик «через N ч» раз в минуту, без потери вкладки */
  setInterval(() => { if (CAL.tab === 'advent' && CAL.theme === 'christmas') paint(); }, 60000);
}

init().catch(e => toast(ru(e)));
