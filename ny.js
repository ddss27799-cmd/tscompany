/* Новогодняя игра из 4 частей, которые включает создатель:
   1 — роллы (распаковка стикеров) · 2 — индекс и награды · 3 — комбинатор · 4 — ёлка.
   Все проверки и шансы — на сервере. */
const NY = { s: null, boxes: [], board: null, tab: 'play', last: null, busy: false, pick: [], combined: null };
const STICKERS = ['❄️', '🎄', '🎁', '⭐', '🔔', '🦌', '🧦', '🍪', '🕯️', '🧤', '🛷', '🎅'];
const PART_TABS = [
  { key: 'play', stage: 1, title: '🎁 Роллы' },
  { key: 'index', stage: 2, title: '📖 Индекс' },
  { key: 'combine', stage: 3, title: '⚗️ Комбинатор' },
  { key: 'tree', stage: 4, title: '🎄 Ёлка' },
];
const TREE_TIERS = [
  { at: 10, nft: 'Динозаврик' },
  { at: 25, nft: 'Мальчик Q' },
  { at: 50, nft: 'Новогодний подарок' },
];

async function load() {
  await loadNftCatalog();
  const [s, boxes] = await Promise.all([val(sb.rpc('ny_state')), val(sb.rpc('gift_boxes_list'))]);
  NY.s = s;
  const { data: { user } } = await sb.auth.getUser();
  const me = user ? await val(sb.from('profiles').select('crystals').eq('id', user.id).maybeSingle()) : null;
  NY.s.crystals = me ? me.crystals : 0;
  NY.boxes = boxes || [];
  NY.pick = NY.pick.filter(id => NY.boxes.some(b => b.id === id));
}
async function loadBoard() {
  NY.board = await val(sb.rpc('ny_leaderboard', { p_limit: 50 }));
  if (NY.board && NY.board.rows) await withRoles(NY.board.rows, 'username');
}

const stageOK = n => NY.s.stage >= n;
const rulesText = s => s.part === 1
  ? 'Соберите 5 одинаковых стикеров. Подарок придёт в инвентарь.'
  : 'Соберите 5 одинаковых или 5 разных стикеров. Подарок придёт в инвентарь.';

/* Подарок с оттенком по шансу: чем лучше подарок, тем ярче */
function giftImg(chance, cls = '', source = '') {
  if (source === 'combine') return `<img class="${cls}" src="gift-combined.png" alt="">`;
  const tier = chance >= 0.2 ? 3 : chance >= 0.08 ? 2 : 1;
  const hue = tier === 3 ? 'hue-rotate(60deg) saturate(1.3)' : tier === 2 ? 'hue-rotate(150deg)' : 'none';
  return `<img class="${cls}" src="christmas-gift.png" alt="" style="filter:${hue}">`;
}

function locked(n) {
  const t = PART_TABS.find(x => x.stage === n);
  return `<div class="ev"><h3>${esc(t ? t.title.replace(/^\S+ /, '') : 'Часть ' + n)} ещё закрыта</h3>
    <p class="txt">Эта часть откроется, когда Создатель её включит. Части идут по порядку.</p></div>`;
}

function playHTML(s) {
  const last = NY.last ? `<div class="ny-last">${STICKERS[NY.last.sticker - 1]}</div>` : '<div class="ny-last">✨</div>';
  let note = '';
  if (NY.last && NY.last.combo) {
    const kind = NY.last.combo === 'distinct' ? '5 разных стикеров' : '5 одинаковых стикеров';
    note = `<p class="ny-note">Комбинация из ${kind}! Подарок лежит в инвентаре.</p>`;
  }
  if (NY.last && NY.last.index_new && s.stage >= 2) {
    note += '<p class="ny-note">Новый стикер в индексе! Награда за него — подарок.</p>';
  }
  const noLeft = s.unwraps_left <= 0;
  return `${factHTML()}<div class="ny-hero">
      <p class="hint" style="text-align:left">Часть ${s.part} · распаковок сегодня: осталось ${s.unwraps_left}${s.bonus ? ` (из них роллов: ${s.bonus})` : ''}</p>
      ${last}
      <button class="ny-gift" data-a="unwrap" ${noLeft ? 'disabled' : ''}><img src="christmas-gift.png" alt="Подарок"></button>
      <p class="hint">${noLeft ? 'На сегодня распаковки закончились. Приходите завтра.' : 'Нажмите на подарок, чтобы распаковать'}</p>
      ${note}
      <p class="ny-rules">${rulesText(s)}</p>
    </div>`;
}

function indexHTML(s) {
  const found = new Set(s.found || []);
  const cells = [];
  for (let i = 1; i <= s.types; i++) {
    const ok = found.has(i);
    cells.push(`<div class="ny-st ${ok ? '' : 'ny-off'}"><div class="e">${ok ? STICKERS[i - 1] : '❔'}</div><small>${ok ? 'найден' : 'не найден'}</small></div>`);
  }
  return `<p class="xp-note">Найдено ${found.size} из ${s.types}</p>
    <div class="xp-bar"><i style="width:${(found.size / s.types) * 100}%"></i></div>
    <p class="hint" style="text-align:left">За каждый новый стикер — подарок. За полный индекс — большой подарок с шансом на NFT.</p>
    <div class="ny-album">${cells.join('')}</div>`;
}

function combineHTML() {
  if (!NY.boxes.length) return '<div class="hint">Подарков нет. Получайте их распаковкой стикеров и в индексе.</div>';
  const list = NY.boxes.map(b => {
    const on = NY.pick.includes(b.id);
    return `<div class="ev ${on ? 'pick' : ''}">
      <div class="gcard" style="border:0;padding:0;background:none">${giftImg(b.chance, 'gcard-img', b.source)}
        <div><b>${b.source === 'combine' ? 'Комбинированный подарок' : 'Подарок'}</b><small>${b.source === 'combine' ? 'Откроется в обычный подарок. Каждые 5 тапов поднимают его на ступень редкости.' : `Шанс на NFT «${esc(b.title)}»: ${(b.chance * 100).toFixed(1)}% · монет: ${b.coins}`}</small></div></div>
      <div class="foot"><span class="sp"></span>
        <button class="${on ? 'sm-b' : 'sm-g'}" data-a="pick" data-id="${b.id}">${on ? '✓ Выбран' : 'Выбрать'}</button></div></div>`;
  }).join('');
  const picked = NY.boxes.filter(b => NY.pick.includes(b.id));
  const preview = picked.length === 2
    ? `<p class="ny-note">Результат: комбинированный подарок. Откроется в обычный подарок, а каждые 5 тапов поднимают его на ступень редкости. Оба подарка исчезнут.</p>`
    : `<p class="hint">Выберите два подарка. Чем лучше подарки, тем лучше результат.</p>`;
  const result = NY.combined ? `<div class="ny-combo-ready"><p class="ny-note">Создан комбинированный подарок!</p><button class="sm-b" data-a="openc" data-id="${NY.combined.id}">Открыть</button></div>` : '';
  return `${preview}<div style="margin:6px 0 10px"><button class="sm-b" data-a="combine" ${picked.length === 2 ? '' : 'disabled'}>Скомбинировать</button></div>${result}${list}`;
}

function treeHTML(s) {
  const t = s.tree || { points: 0, tier: 0, ornaments: 0 };
  const next = TREE_TIERS.find(x => x.at > t.points);
  const prevAt = t.tier ? TREE_TIERS[t.tier - 1].at : 0;
  const goal = next ? next.at : TREE_TIERS[TREE_TIERS.length - 1].at;
  const pct = next ? Math.min(100, ((t.points - prevAt) / (goal - prevAt)) * 100) : 100;
  const orn = '✨'.repeat(t.ornaments);
  const tiers = TREE_TIERS.map((x, i) => `<div class="log">${t.points >= x.at ? '✓' : '○'} ${x.at} очков — ${esc(x.nft)}</div>`).join('');
  const list = NY.boxes.length
    ? NY.boxes.map(b => `<div class="ev"><div class="gcard" style="border:0;padding:0;background:none">${giftImg(b.chance, 'gcard-img', b.source)}
        <div><b>Подарок</b><small>Шанс ${(b.chance * 100).toFixed(1)}% · чем лучше, тем больше очков</small></div></div>
        <div class="foot"><span class="sp"></span><button class="sm-b" data-a="treeput" data-id="${b.id}">Под ёлку</button></div></div>`).join('')
    : '<div class="hint">Подарков нет. Положите под ёлку то, что получили в игре.</div>';
  return `<div class="ny-hero">
      <div class="ny-tree">🎄</div>
      <div class="ny-orn">${orn || '<span class="hint">Ёлка без украшений</span>'}</div>
      <p class="xp-note">Очки: ${t.points}${next ? ` · до следующего яруса ${next.at - t.points}` : ' · все ярусы открыты'}</p>
      <div class="xp-bar"><i style="width:${pct}%"></i></div>
      <button class="sm-g" data-a="decorate" ${t.ornaments >= 20 ? 'disabled' : ''}>Украсить ёлку · 5 монет</button>
      <div style="margin:10px 0 4px;text-align:left">${tiers}</div>
    </div>${list}`;
}

function boardHTML() {
  const b = NY.board;
  if (!b) return '<div class="hint">Загрузка...</div>';
  const note = b.frozen
    ? '<p class="hint" style="text-align:left">Лидерборд заморожен. Итоги зафиксированы.</p>'
    : '<p class="hint" style="text-align:left">Глобальный лидерборд по открытым подаркам. Заморозится 19 декабря.</p>';
  const rows = (b.rows || []).map((r, i) => `<div class="lb-row ${lbClass(r)}">
      <span class="rk">${i + 1}</span>
      <span class="nm"><b>${esc(r.display_name || r.username)}${lbTag(r)}</b><small>@${esc(r.username)}</small></span>
      <span class="gf">${r.gifts} 🎁</span></div>`).join('');
  return note + (rows || '<div class="hint">Пока никто не открыл подарок. Станьте первым!</div>');
}

/* Баннер: зимняя улица, отсчёт до Нового года */
function sceneHTML() {
  return `<section class="ny-scene">
    <div class="ny-scene-in">
      <span class="kick">Новогодняя игра</span>
      <h1>Зимняя ночь</h1>
      <p class="cal-count">До Нового года: <b>${xmasCountdown()}</b></p>
    </div>
  </section>`;
}

function factHTML() {
  const f = xmasFactToday();
  return `<div class="fact-strip"><span class="kick">Факт дня · ${esc(f.title)}</span><p>${esc(f.text)}</p></div>`;
}

function bodyFor(key) {
  const s = NY.s;
  if (key === 'board') return boardHTML();
  if (!stageOK(PART_TABS.find(t => t.key === key).stage)) return locked(PART_TABS.find(t => t.key === key).stage);
  return { play: () => playHTML(s), index: () => indexHTML(s), combine: combineHTML, tree: () => treeHTML(s) }[key]();
}

function paint() {
  const s = NY.s;
  const tabs = PART_TABS.map(t => {
    const open = s.stage >= t.stage;
    return `<button class="tab-b ${NY.tab === t.key ? 'on' : ''}" data-tab="${t.key}" ${open ? '' : 'style="opacity:.55"'}>${open ? t.title : '🔒 ' + t.title.replace(/^\S+ /, '')}</button>`;
  }).concat([`<button class="tab-b ${NY.tab === 'board' ? 'on' : ''}" data-tab="board">🏆 Лидерборд</button>`]).join('');
  $('#app').innerHTML = `<div class="page-wrap">
    <header class="topbar">
      <a class="ib" href="games.html" title="Игры">‹</a>
      <div class="brand">${qBrand('games')}Новогодняя</div>
      <div class="sp"></div>
      <span class="sub">${COIN_IMG} ${s.coins} · ${CRYS_IMG} ${s.crystals ?? 0} · 🎁 ${NY.boxes.length}</span>
    </header>
    <div class="page">${sceneHTML()}<div class="tabs">${tabs}</div>${bodyFor(NY.tab)}</div>
  </div>`;
}

async function run(fn) {
  if (NY.busy) return;
  NY.busy = true;
  try {
    return await fn();
  } catch (err) {
    toast(ru(err));
  } finally {
    NY.busy = false;
  }
}

document.addEventListener('click', async e => {
  const tab = e.target.closest('[data-tab]');
  if (tab) {
    NY.tab = tab.dataset.tab;
    if (NY.tab === 'board') await run(loadBoard);
    if (NY.tab === 'board' && NY.board) return paint();
    return paint();
  }
  const el = e.target.closest('[data-a]');
  if (!el || NY.busy) return;
  const a = el.dataset.a;

  if (a === 'unwrap') {
    el.classList.add('shake');
    await run(async () => {
      const r = await val(sb.rpc('ny_unwrap'));
      NY.last = r;
      if (r.combo) toast('Подарок лежит в инвентаре');
      await load();
      paint();
    });
  } else if (a === 'pick') {
    const id = el.dataset.id;
    NY.pick = NY.pick.includes(id) ? NY.pick.filter(x => x !== id) : NY.pick.concat(id).slice(-2);
    paint();
  } else if (a === 'combine') {
    if (NY.pick.length !== 2) return;
    await run(async () => {
      const r = await val(sb.rpc('ny_combine', { p_a: NY.pick[0], p_b: NY.pick[1] }));
      NY.combined = r;
      NY.pick = [];
      toast('Подарки соединены');
      await load();
      paint();
    });
  } else if (a === 'openc') {
    const id = el.dataset.id;
    NY.combined = null;
    NY.busy = true;
    try {
      await GIFTS.openCombined(id, async () => { await load(); paint(); });
    } finally {
      NY.busy = false;
    }
  } else if (a === 'treeput') {
    await run(async () => {
      const r = await val(sb.rpc('ny_tree_put', { p_box: el.dataset.id }));
      if (r.won && r.won.length) {
        const first = r.won[0];
        nftReveal(first.key, first.serial);
        if (r.won.length > 1) toast(`Ещё NFT: ${r.won.length - 1}`);
      } else {
        toast(`Очков: ${r.points}`);
      }
      await load();
      paint();
    });
  } else if (a === 'decorate') {
    await run(async () => {
      const r = await val(sb.rpc('ny_tree_decorate'));
      toast(`Украшений на ёлке: ${r.ornaments}`);
      await load();
      paint();
    });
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
  xmasSnow();
  setInterval(paint, 60000);
}
init().catch(e => toast(ru(e)));
