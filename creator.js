/* Экран Создателя: роли, разрешения всех ролей, назначение ролей, NFT, роллы и лидерборд.
   Доступ проверяется на сервере: каждая функция сама решает, можно ли действие. */
const PERMS = [
  ['panel', 'Панель'],
  ['users.ban', 'Баны'],
  ['users.roles', 'Роли людей'],
  ['gifts.send', 'Подарки'],
  ['nft.manage', 'NFT'],
  ['leaderboard.manage', 'Лидерборд'],
  ['rolls.grant', 'Роллы'],
  ['theme.set', 'Тема'],
];
const CR = { data: null, busy: false, stage: 1 };

async function load() {
  await loadNftCatalog();
  CR.cases = (await val(sb.from('gift_cases').select('*').order('created_at', { ascending: false }))) || [];
  CR.data = await val(sb.rpc('creator_overview'));
  CR.stage = (await val(sb.rpc('ny_state'))).stage;
  paint();
}

function allowed(role, perm) {
  return CR.data.matrix.some(m => m.role === role && m.perm === perm && m.allowed);
}

function rolesTable() {
  const head = PERMS.map(([, t]) => `<th>${esc(t)}</th>`).join('');
  const rows = CR.data.roles.map(r => {
    const cells = PERMS.map(([k]) => `<td><input type="checkbox" data-a="perm" data-role="${esc(r.key)}" data-perm="${k}" ${allowed(r.key, k) ? 'checked' : ''}></td>`).join('');
    const del = r.builtin ? '' : ` <button class="sm-g" data-a="delrole" data-key="${esc(r.key)}" style="color:#ff6b8a">🗑</button>`;
    return `<tr><td>${esc(r.emoji)} ${esc(r.title)} <small>${esc(r.key)}</small>${del}</td>${cells}</tr>`;
  }).join('');
  return `<div style="overflow-x:auto"><table class="ptab"><thead><tr><th>Роль</th>${head}</tr></thead><tbody>${rows}</tbody></table></div>
    <p class="hint" style="text-align:left">Создатель имеет все разрешения всегда и в таблице не меняется.</p>`;
}

function roleFormHTML() {
  return `<div class="adm-row" style="gap:8px;flex-wrap:wrap">
    <input id="rk" class="field-i" placeholder="ключ (латиница)" maxlength="20" style="margin:0;width:150px">
    <input id="rt" class="field-i" placeholder="Название" maxlength="40" style="margin:0;flex:1;min-width:140px">
    <input id="re" class="field-i" placeholder="Значок" maxlength="8" value="🏷️" style="margin:0;width:90px">
    <input id="rc" class="field-i" type="color" value="#8f7bff" style="margin:0;width:60px;padding:4px">
    <button class="sm-b" data-a="mkrole">Создать роль</button></div>`;
}

function assignHTML() {
  const custom = CR.data.roles.filter(r => !r.builtin);
  const opts = custom.map(r => `<option value="${esc(r.key)}">${esc(r.emoji)} ${esc(r.title)}</option>`).join('');
  const list = (CR.data.assignments || []).map(a => `<div class="log">@${esc(a.username)} · ${esc(a.role)}</div>`).join('');
  return `${custom.length ? `<div class="adm-row" style="gap:8px;flex-wrap:wrap">
    <input id="au" class="field-i" placeholder="Логин" style="margin:0;flex:1;min-width:150px">
    <select id="ar" class="field-i" style="margin:0;width:auto">${opts}</select>
    <button class="sm-b" data-a="assign" data-on="1">Выдать</button>
    <button class="sm-g" data-a="assign" data-on="0">Забрать</button></div>` : '<div class="hint">Сначала создайте свою роль.</div>'}
    <div style="margin-top:8px">${list || ''}</div>`;
}

/* Форма NFT: картинка — ссылка. Превью показывается сразу, если ссылка не открывается — видно сразу. */
function nftFormHTML() {
  return `<div class="adm-row" style="gap:8px;flex-wrap:wrap">
    <input id="nk" class="field-i" placeholder="ключ (латиница)" maxlength="30" style="margin:0;width:150px">
    <input id="nt" class="field-i" placeholder="Название NFT" maxlength="60" style="margin:0;flex:1;min-width:150px">
    <select id="ntype" class="field-i" style="margin:0;width:160px">
      <option value="collectible">Коллекционный</option><option value="frame">Рамка</option><option value="banner">Баннер</option>
    </select>
    <select id="nrar" class="field-i" style="margin:0;width:140px">
      <option value="common">Обычный</option><option value="rare">Редкий</option><option value="epic">Эпический</option><option value="mythic">Мифический</option><option value=\"superrare\">Сверхредкий</option><option value=\"legendary\">Легендарный</option><option value=\"hacker\">Hacker</option><option value=\"secret\">Secret</option><option value=\"divine\">Divine</option><option value=\"ultra_legendary\">Ultra Legendary</option>
    </select>
    <input id="nc" class="field-i" type="number" min="0" max="100" step="0.01" value="0" placeholder="Шанс %" style="margin:0;width:110px">
    <input id="nm" class="field-i" type="number" min="1" placeholder="Тираж (пусто = без лимита)" style="margin:0;width:200px">
    <label class="hint" style="padding:0"><input id="ntr" type="checkbox" checked> можно передавать</label>
  </div>
  <div class="adm-row" style="gap:10px;align-items:center;margin-top:10px">
    <input id="nimg" class="field-i" placeholder="Ссылка на картинку, например https://…/nft.png" style="margin:0;flex:1;min-width:220px">
    <div id="nprev" class="nft-noimg" style="width:72px;height:72px;font-size:30px">💎</div>
  </div>
  <div style="margin-top:8px"><button class="sm-b" data-a="mknft">Создать NFT</button></div>
  <p class="hint" style="text-align:left;padding:8px 0 0">Вставьте ссылку на картинку (https://). Превью справа покажет, открывается ли она. Рамки и баннеры можно без картинки: они оформляются сами.</p>
  <div class="sec" style="padding-left:0">Сменить картинку у NFT</div>
  <div class="adm-row" style="gap:8px;flex-wrap:wrap">
    <input id="ik" class="field-i" placeholder="ключ NFT" maxlength="30" style="margin:0;width:150px">
    <input id="ii" class="field-i" placeholder="новая ссылка на картинку" style="margin:0;flex:1;min-width:220px">
    <button class="sm-g" data-a="setnftimg">Сохранить картинку</button></div>`;
}

function rollsFormHTML() {
  return `<div class="adm-row" style="gap:8px;flex-wrap:wrap">
    <input id="ru" class="field-i" placeholder="Логин" style="margin:0;flex:1;min-width:150px">
    <input id="rn" class="field-i" type="number" min="1" max="500" value="5" style="margin:0;width:110px">
    <button class="sm-b" data-a="rolls">Выдать роллы</button></div>
    <p class="hint" style="text-align:left;padding:6px 0 0">Роллы — это распаковки в Новогодней игре сверх дневного лимита.</p>`;
}

function boardFormHTML() {
  return `<div class="adm-row" style="gap:8px;flex-wrap:wrap">
    <label class="hint" style="margin:0">Часть 2 с <input id="sp2" class="field-i" type="date" style="margin:0;width:auto"></label>
    <label class="hint" style="margin:0">Заморозка <input id="sfr" class="field-i" type="date" style="margin:0;width:auto"></label>
    <button class="sm-b" data-a="saveschedule">Сохранить даты</button></div>
    <div style="margin-top:10px"><button class="sm-g" data-a="resetlb" style="color:#ff6b8a">Обнулить лидерборд</button></div>`;
}

/* ---------- КЕЙСЫ СОЗДАТЕЛЯ ---------- */
const CASE_TIERS = [['common', 'Обычный'], ['rare', 'Редкий'], ['superrare', 'Сверхредкий'],
  ['epic', 'Эпический'], ['mythic', 'Мифический'], ['legendary', 'Легендарный']];
const CASE_SFX = [['classic', 'Классика'], ['crystal', 'Кристалл'], ['thunder', 'Гром'], ['royal', 'Королевский']];
const pctOf = v => `${Math.round(Number(v) * 100)}%`;

function caseCardHTML(c) {
  const tier = (CASE_TIERS.find(t => t[0] === c.start_tier) || [])[1] || c.start_tier;
  const sfx = (CASE_SFX.find(t => t[0] === c.sfx) || [])[1] || c.sfx;
  return `<div class="ev" style="margin-bottom:8px">
    <div class="gcard" style="border:0;padding:0;background:none">
      <img class="gcard-img" src="${esc(c.image_url || 'gift-common.png')}" alt="" onerror="this.src='gift-common.png'">
      <div><b>${esc(c.title)}</b>
        <small>Старт: ${tier} · звук: ${sfx} · улучшение ${pctOf(c.upgrade_chance)} · продолжение ${pctOf(c.continue_chance)}${c.active ? '' : ' · выключен'}</small></div>
    </div>
    <div class="adm-row" style="gap:8px;flex-wrap:wrap;margin-top:8px">
      <input class="field-i cs-user" placeholder="Логин (пусто = всем)" maxlength="40" style="margin:0;flex:1;min-width:150px">
      <input class="field-i cs-count" type="number" min="1" max="10" value="1" style="margin:0;width:90px">
      <button class="sm-b" data-a="sendcase" data-id="${c.id}" ${c.active ? '' : 'disabled'}>Выдать</button>
      <button class="sm-g" data-a="togglecase" data-id="${c.id}" data-on="${c.active ? 0 : 1}">${c.active ? 'Выключить' : 'Включить'}</button>
    </div></div>`;
}

function casesHTML() {
  const opts = (list, id) => list.map(([k, v]) => `<option value="${k}" ${k === id ? 'selected' : ''}>${v}</option>`).join('');
  const form = `<div class="adm-row" style="gap:8px;flex-wrap:wrap">
      <input id="cc-t" class="field-i" placeholder="Название кейса" maxlength="60" style="margin:0;flex:1;min-width:160px">
      <select id="cc-tier" class="field-i" style="margin:0;width:160px">${opts(CASE_TIERS, 'common')}</select>
      <select id="cc-sfx" class="field-i" style="margin:0;width:160px">${opts(CASE_SFX, 'classic')}</select>
      <button class="sm-g" data-a="previewsfx">▶ Послушать звук</button>
    </div>
    <div class="adm-row" style="gap:8px;flex-wrap:wrap;margin-top:8px">
      <input id="cc-img" class="field-i" placeholder="Ссылка на картинку кейса (https://…)" style="margin:0;flex:1;min-width:220px">
      <label class="hint" style="margin:0">Шанс улучшения <input id="cc-up" class="field-i" type="number" min="0" max="100" value="10" style="margin:0;width:80px">%</label>
      <label class="hint" style="margin:0">Продолжение <input id="cc-cont" class="field-i" type="number" min="0" max="100" value="50" style="margin:0;width:80px">%</label>
    </div>
    <div style="margin-top:8px"><button class="sm-b" data-a="mkcase">Создать кейс</button></div>
    <p class="hint" style="text-align:left;padding:6px 0 0">Шанс улучшения — подарок получит возможность улучшаться. Продолжение — шанс, что после повышения будет ещё одно. Оба задаются для каждого кейса отдельно.</p>`;
  const list = CR.cases.length
    ? CR.cases.map(caseCardHTML).join('')
    : '<div class="hint">Кейсов пока нет. Создайте первый выше.</div>';
  return form + `<div class="sec" style="padding-left:0">Мои кейсы</div>` + list;
}

function paint() {
  const sec = (t, body) => `<div class="sec" style="padding-left:0">${t}</div><div class="ev">${body}</div>`;
  $('#app').innerHTML = `<div class="page-wrap">
    <header class="topbar">
      <a class="ib" href="index.html" title="В чаты">‹</a>
      <div class="brand">${qBrand('creator')}Создатель</div>
      <div class="sp"></div><span class="sub">🌟 Создатель</span>
    </header>
    <div class="page">
      ${sec('Роли и разрешения', rolesTable())}
      ${sec('Новая роль', roleFormHTML())}
      ${sec('Назначить свою роль', assignHTML())}
      ${sec('Создать NFT', nftFormHTML())}
      ${sec('Кейсы', casesHTML())}
      ${sec('Роллы', rollsFormHTML())}
      ${sec('Части Новогодней игры', stageHTML())}
      ${sec('Лидерборд динозаврика', dinoBoardHTML())}
      ${sec('Лидерборд новогодней игры', boardFormHTML())}
    </div></div>`;
  setDefaultDates();
}

function stageHTML() {
  const names = { 1: 'Роллы', 2: 'Индекс и награды', 3: 'Комбинатор', 4: 'Ёлка' };
  const btns = [1, 2, 3, 4].map(n => `<button class="${CR.stage === n ? 'sm-b' : 'sm-g'}" data-a="stage" data-n="${n}">${n}. ${names[n]}</button>`).join(' ');
  return `<p class="hint" style="text-align:left">Сейчас открыта часть ${CR.stage}. Открытые части остаются доступны. Часть можно включить, когда нужно.</p><div style="display:flex;gap:8px;flex-wrap:wrap">${btns}</div>`;
}
function dinoBoardHTML() {
  return `<p class="hint" style="text-align:left">Сейчас лидерборд заморожен. Включите его, чтобы игроки снова могли попадать в таблицу.</p><div style="display:flex;gap:8px"><button class="sm-g" data-a="dinoboard" data-f="1">Заморозить</button><button class="sm-b" data-a="dinoboard" data-f="0">Открыть</button></div>`;
}
function setDefaultDates() {
  const p2 = $('#sp2'), fr = $('#sfr');
  if (p2 && !p2.value) p2.value = '2026-12-12';
  if (fr && !fr.value) fr.value = '2026-12-19';
}

async function run(fn, okMsg) {
  if (CR.busy) return;
  CR.busy = true;
  try {
    await fn();
    if (okMsg) toast(okMsg);
    await load();
  } catch (err) {
    toast(ru(err));
  } finally {
    CR.busy = false;
  }
}

document.addEventListener('change', e => {
  const el = e.target;
  if (el.dataset.a !== 'perm') return;
  run(() => val(sb.rpc('creator_set_role_perm', { p_role: el.dataset.role, p_perm: el.dataset.perm, p_allowed: el.checked })), 'Разрешение сохранено');
});

document.addEventListener('click', async e => {
  const el = e.target.closest('[data-a]');
  if (!el || el.dataset.a === 'perm') return;
  const a = el.dataset.a;

  if (a === 'mkrole') {
    const key = ($('#rk').value || '').trim().toLowerCase();
    const title = ($('#rt').value || '').trim();
    if (!key || !title) return toast('Укажите ключ и название');
    return run(() => val(sb.rpc('creator_create_role', { p_key: key, p_title: title, p_emoji: $('#re').value, p_color: $('#rc').value })), 'Роль создана');
  }
  if (a === 'delrole') {
    if (!confirm('Удалить роль? У всех, кто её имел, она пропадёт.')) return;
    return run(() => val(sb.rpc('creator_delete_role', { p_key: el.dataset.key })), 'Роль удалена');
  }
  if (a === 'assign') {
    const u = ($('#au').value || '').trim().replace(/^@/, '');
    if (!u) return toast('Укажите логин');
    const on = el.dataset.on === '1';
    return run(() => val(sb.rpc('creator_assign_role', { p_username: u, p_role: $('#ar').value, p_on: on })), on ? 'Роль выдана' : 'Роль забрана');
  }
  if (a === 'mknft') {
    const key = ($('#nk').value || '').trim().toLowerCase();
    const title = ($('#nt').value || '').trim();
    const chance = parseFloat(String($('#nc').value).replace(',', '.')) / 100;
    const maxRaw = ($('#nm').value || '').trim();
    const img = ($('#nimg').value || '').trim();
    if (!key || !title) return toast('Укажите ключ и название');
    if (img && !/^https:\/\//.test(img)) return toast('Ссылка на картинку должна начинаться с https://');
    return run(() => val(sb.rpc('create_nft_v2', {
      p_key: key, p_title: title, p_chance: chance, p_max: maxRaw ? parseInt(maxRaw, 10) : null,
      p_kind: $('#ntype').value, p_rarity: $('#nrar').value, p_tradable: $('#ntr').checked,
      p_image: img || null })), 'NFT создан');
  }
  if (a === 'previewsfx') { SFX.preview($('#cc-sfx').value); return; }
  if (a === 'mkcase') {
    const title = ($('#cc-t').value || '').trim();
    const img = ($('#cc-img').value || '').trim();
    if (!title) return toast('Укажите название кейса');
    if (img && !/^https:\/\//.test(img)) return toast('Картинка — ссылка на https://');
    const pct = v => parseFloat(String(v).replace(',', '.')) / 100;
    return run(() => val(sb.rpc('creator_create_case', {
      p_title: title, p_image: img || null, p_start: $('#cc-tier').value,
      p_upgrade: pct($('#cc-up').value), p_continue: pct($('#cc-cont').value), p_sfx: $('#cc-sfx').value })), 'Кейс создан');
  }
  if (a === 'sendcase') {
    const card = el.closest('.ev');
    const user = (card.querySelector('.cs-user').value || '').trim().replace(/^@/, '');
    const count = parseInt(card.querySelector('.cs-count').value, 10);
    if (!count) return toast('Укажите количество');
    if (!user && !confirm(`Выдать ${count} шт. всем пользователям?`)) return;
    return run(() => val(sb.rpc('creator_send_case', { p_case: el.dataset.id, p_username: user || null, p_count: count })),
      user ? `Выдано: @${user}` : 'Выдано всем');
  }
  if (a === 'togglecase') {
    return run(() => val(sb.rpc('creator_set_case_active', { p_case: el.dataset.id, p_active: el.dataset.on === '1' })),
      el.dataset.on === '1' ? 'Кейс включён' : 'Кейс выключен');
  }
  if (a === 'setnftimg') {
    const key = ($('#ik').value || '').trim().toLowerCase();
    const img = ($('#ii').value || '').trim();
    if (!key) return toast('Укажите ключ NFT');
    if (img && !/^https:\/\//.test(img)) return toast('Ссылка на картинку должна начинаться с https://');
    return run(() => val(sb.rpc('set_nft_image', { p_key: key, p_image: img || null })), 'Картинка сохранена');
  }
  if (a === 'rolls') {
    const u = ($('#ru').value || '').trim().replace(/^@/, '');
    const n = parseInt($('#rn').value, 10);
    if (!u) return toast('Укажите логин');
    if (!(n >= 1 && n <= 500)) return toast('Роллов от 1 до 500');
    return run(() => val(sb.rpc('grant_rolls', { p_username: u, p_count: n })), `Роллы выданы: ${n}`);
  }
  if (a === 'saveschedule') {
    const p2 = $('#sp2').value, fr = $('#sfr').value;
    if (!p2 || !fr) return toast('Укажите обе даты');
    return run(() => val(sb.rpc('set_ny_schedule', { p_part2: p2, p_freeze: fr })), 'Даты сохранены');
  }
  if (a === 'stage') {
    return run(() => val(sb.rpc('creator_set_ny_stage', { p_stage: parseInt(el.dataset.n, 10) })), `Открыта часть ${el.dataset.n}`);
  }
  if (a === 'dinoboard') {
    return run(() => val(sb.rpc('creator_set_dino_board', { p_frozen: el.dataset.f === '1' })), el.dataset.f === '1' ? 'Лидерборд заморожен' : 'Лидерборд открыт');
  }
  if (a === 'resetlb') {
    if (!confirm('Обнулить лидерборд новогодней игры? Это нельзя отменить.')) return;
    return run(() => val(sb.rpc('reset_ny_leaderboard')), 'Лидерборд обнулён');
  }
});

async function init() {
  applyTheme();
  const { data: { session } } = await sb.auth.getSession();
  if (!session) {
    $('#app').innerHTML = loginGateHTML('creator', 'Создатель', 'Войдите в аккаунт Quik, чтобы открыть этот экран.');
    return;
  }
  const me = await val(sb.rpc('my_perms'));
  if (me.role !== 'creator') {
    $('#app').innerHTML = `<div class="page-wrap"><div class="page"><h2>Нет доступа</h2><p class="hint">Этот экран только для Создателя.</p><a class="btn" href="index.html">В чаты</a></div></div>`;
    return;
  }
  await load();
}
init().catch(e => toast(ru(e)));

document.addEventListener('input', e => {
  if (e.target.id !== 'nimg') return;
  const box = document.querySelector('#nprev');
  const url = e.target.value.trim();
  if (!url) { box.outerHTML = '<div id="nprev" class="nft-noimg" style="width:72px;height:72px;font-size:30px">💎</div>'; return; }
  box.outerHTML = `<img id="nprev" src="${esc(url)}" alt="" style="width:72px;height:72px;object-fit:contain;border-radius:14px;background:#ffffff10" onerror="this.outerHTML='<div id=&quot;nprev&quot; class=&quot;nft-noimg&quot; style=&quot;width:72px;height:72px;font-size:30px;color:#ff6b8a&quot; title=&quot;Картинка не открывается&quot;>⚠️</div>'">`;
});
