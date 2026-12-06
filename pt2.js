/* Новогодняя PT2: «Ловля подарков». Открыта только для Создателя, или для всех, если её открыл Создатель.
   Очки и награды считает сервер (pt2_submit). Лидерборд: Создатель отмечен красным и «вне игры». */
const PT = { st: null, tab: 'play', board: [], run: null, raf: 0, last: 0, cx: null, keys: {}, best: 0, canStartAt: 0, paused: false, poll: null, busy: false };
const W = 360, H = 520;
const EMO = { gift: '🎁', gold: '🌟', coal: '⚫' };

function setupCanvas() {
  const cv = $('#pt-cv');
  if (!cv) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = W * dpr; cv.height = H * dpr;
  PT.cx = cv.getContext('2d');
  PT.cx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

/* ---------- Игровой цикл ---------- */
function newRun() {
  return { x: W / 2, tx: W / 2, lives: 3, score: 0, combo: 0, t: 0, spawn: 0, items: [], over: false,
           gold: PT.st && PT.st.is_creator ? 0.2 : 0.1, fx: [] };
}
function mult(r) { return 1 + Math.min(2, Math.floor(r.combo / 5)); }
function spawn() {
  const r = PT.run;
  const roll = Math.random();
  let kind = 'gift', k = 1;
  if (roll < r.gold) { kind = 'gold'; k = 1.15; }
  else if (roll < r.gold + 0.1) { kind = 'coal'; k = 1.05; }
  r.items.push({ x: 30 + Math.random() * (W - 60), y: -24, kind, k, done: false });
}
function burst(x, y, color) {
  const r = PT.run;
  for (let i = 0; i < 10; i++) {
    const a = Math.random() * Math.PI * 2, s = 40 + Math.random() * 90;
    r.fx.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 40, life: 0.5, color });
  }
}
function catchIt(it) {
  const r = PT.run;
  if (it.kind === 'coal') { r.lives--; r.combo = 0; burst(it.x, it.y, '#444'); return; }
  const base = it.kind === 'gold' ? 50 : 10;
  r.combo++;
  r.score += base * mult(r);
  burst(it.x, it.y, it.kind === 'gold' ? '#ffd76a' : '#ff6aa8');
}
function update(dt) {
  const r = PT.run;
  if (r.over) return;
  if (PT.keys.left) r.tx -= 420 * dt;
  if (PT.keys.right) r.tx += 420 * dt;
  r.tx = Math.max(40, Math.min(W - 40, r.tx));
  r.x += (r.tx - r.x) * Math.min(1, dt * 14);

  r.t += dt;
  r.spawn -= dt;
  if (r.spawn <= 0) { spawn(); r.spawn = Math.max(0.32, 0.85 - r.t * 0.012); }

  const speed = Math.min(360, 120 + r.t * 5);
  for (const it of r.items) it.y += speed * it.k * dt;
  for (const it of r.items) {
    if (!it.done && Math.abs(it.x - r.x) < 38 && Math.abs(it.y - (H - 60)) < 28) { it.done = true; catchIt(it); }
  }
  for (const it of r.items) {
    if (!it.done && it.y > H + 20) { it.done = true; if (it.kind !== 'coal') r.combo = 0; }
  }
  r.items = r.items.filter(it => !it.done);
  r.fx = r.fx.filter(f => (f.life -= dt) > 0).map(f => ({ ...f, x: f.x + f.vx * dt, y: f.y + f.vy * dt, vy: f.vy + 160 * dt }));
  if (r.lives <= 0) { r.over = true; endRun(); }
}

function drawIdle() {
  const c = PT.cx;
  if (!c) return;
  const g = c.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#15103d'); g.addColorStop(1, '#3b1c5e');
  c.fillStyle = g; c.fillRect(0, 0, W, H);
  c.textAlign = 'center'; c.textBaseline = 'middle';
  c.font = '80px system-ui, sans-serif'; c.fillText('🛷', W / 2, H / 2 - 20);
  c.fillStyle = '#fff'; c.font = '600 16px system-ui, sans-serif';
  c.fillText('Нажмите «Начать»', W / 2, H / 2 + 60);
}
function draw() {
  const c = PT.cx, r = PT.run;
  if (!c) return;
  if (!r) return drawIdle();
  const g = c.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#15103d'); g.addColorStop(1, '#3b1c5e');
  c.fillStyle = g; c.fillRect(0, 0, W, H);
  c.fillStyle = 'rgba(255,255,255,.55)';
  for (let i = 0; i < 40; i++) c.fillRect((i * 97) % W, (i * 53 + r.t * 30) % H, 2, 2);
  c.textAlign = 'center'; c.textBaseline = 'middle';
  c.font = '28px system-ui, sans-serif';
  for (const it of r.items) c.fillText(EMO[it.kind], it.x, it.y);
  c.font = '44px system-ui, sans-serif';
  c.fillText('🛷', r.x, H - 46);
  for (const f of r.fx) { c.globalAlpha = Math.max(0, f.life * 2); c.fillStyle = f.color; c.fillRect(f.x, f.y, 4, 4); }
  c.globalAlpha = 1;
  c.fillStyle = '#fff'; c.font = '600 16px system-ui, sans-serif'; c.textAlign = 'left';
  c.fillText(`Очки ${r.score}`, 14, 24);
  c.textAlign = 'right';
  c.fillText('❤'.repeat(Math.max(0, r.lives)), W - 14, 24);
  if (r.combo >= 5) { c.textAlign = 'center'; c.fillStyle = '#ffd76a'; c.fillText(`серия ×${mult(r)}`, W / 2, 24); }
}

function frame(ts) {
  if (!PT.run || PT.paused) return;
  const dt = Math.min(0.05, (ts - PT.last) / 1000 || 0);
  PT.last = ts;
  update(dt);
  draw();
  if (PT.run && PT.run.over) { draw(); return; }
  PT.raf = requestAnimationFrame(frame);
}
function startRun() {
  if (PT.run && !PT.run.over) return;
  if (Date.now() < PT.canStartAt) return;
  PT.paused = false;
  PT.run = newRun();
  PT.last = performance.now();
  cancelAnimationFrame(PT.raf);
  PT.raf = requestAnimationFrame(frame);
  paintOverlay();
}
function pauseRun(on) {
  if (!PT.run || PT.run.over) return;
  PT.paused = on;
  if (on) cancelAnimationFrame(PT.raf);
  else { PT.last = performance.now(); PT.raf = requestAnimationFrame(frame); }
  paintOverlay();
}
async function endRun() {
  cancelAnimationFrame(PT.raf);
  const score = PT.run.score;
  PT.canStartAt = Date.now() + 2200;
  paintOverlay();
  setTimeout(paintOverlay, 2300);
  try {
    const r = await val(sb.rpc('pt2_submit', { p_score: score }));
    PT.best = Math.max(PT.best, r.best);
    PT.st.best = PT.best;
    toast(r.boxes ? `🎁 Подарков получено: ${r.boxes}` : 'Результат сохранён');
    paintOverlay();
  } catch (e) { toast(ru(e)); }
}

/* ---------- Разметка ---------- */
function overlayHTML() {
  const r = PT.run;
  if (r && !r.over && !PT.paused) return '';
  let title = 'Ловля подарков', text = 'Двигайте сани мышкой, пальцем или стрелками. Жёлтые звёзды дают больше очков. Угли отнимают жизнь.';
  let btn = 'Начать';
  if (PT.paused) { title = 'Пауза'; btn = 'Продолжить'; text = 'Игра остановлена.'; }
  if (r && r.over) { title = 'Игра окончена'; text = `Очки: ${r.score}. Лучший результат: ${PT.best}.`; btn = 'Ещё раз'; }
  const wait = PT.canStartAt > Date.now() ? ' disabled' : '';
  return `<div class="pt-over"><div class="pt-card"><h2>${title}</h2><p>${text}</p>
    <button class="btn" data-a="${PT.paused ? 'resume' : 'start'}"${wait}>${btn}</button></div></div>`;
}
function paintOverlay() {
  const box = $('#pt-ov');
  if (box) box.innerHTML = overlayHTML();
}
function playHTML() {
  const creator = PT.st.is_creator;
  const bar = creator
    ? `<div class="pt-ctl"><div><b>Вы Создатель</b><small> ${PT.st.open ? 'Игра открыта для всех' : 'Игра закрыта для всех'}</small></div>
         <button class="${PT.st.open ? 'sm-g' : 'sm-b'}" data-a="toggle">${PT.st.open ? 'Закрыть для всех' : 'Открыть для всех'}</button></div>`
    : '';
  return `${bar}
    <div class="pt-stage"><canvas id="pt-cv" class="pt-cv" aria-label="Игровое поле"></canvas><div id="pt-ov">${overlayHTML()}</div></div>
    <p class="hint pt-rules">${creator ? 'Мастерская Создателя: золотых звёзд больше. Вы играете вне рейтинга, поэтому в лидерборде отмечены «вне игры».' : 'Очки сохраняются автоматически. Каждый новый порог (500, 1500, 3000, 6000) даёт подарок с шансом на NFT.'}</p>`;
}
function boardHTML() {
  if (!PT.board.length) return '<div class="hint">Пока никто не играл. Станьте первым.</div>';
  return PT.board.map((r, i) => `<div class="lb-row ${lbClass(r)}"><span class="rk">${i + 1}</span>
    <span class="nm"><b>${esc(r.display_name || r.username)}${lbTag(r)}</b><small>@${esc(r.username)}</small></span>
    <span class="gf">${r.best}</span></div>`).join('');
}
function closedHTML() {
  return `<div class="ev"><h3>Игра закрыта</h3><p class="txt">Новогодняя PT2 откроется, когда её включит Создатель. Следите за новостями в «События».</p></div>`;
}
function paint() {
  const st = PT.st;
  const tabs = [['play', '🛷 Играть'], ['board', '🏆 Лидерборд']]
    .map(([k, t]) => `<button class="tab-b ${PT.tab === k ? 'on' : ''}" data-tab="${k}">${t}</button>`).join('');
  let body;
  if (!st.available) body = closedHTML();
  else body = PT.tab === 'board' ? boardHTML() : playHTML();
  $('#app').innerHTML = `<div class="page-wrap">
    <header class="topbar"><a class="ib" href="games.html" title="Игры">‹</a>
      <div class="brand">Новогодняя PT2</div><div class="sp"></div>
      ${st.is_creator ? '<span class="sub">Создатель</span>' : ''}
      <span class="sub">Лучший: ${PT.best}</span></header>
    <div class="page"><div class="tabs">${st.available ? tabs : ''}</div>${body}</div></div>`;
  if (st.available && PT.tab === 'play') {
    setupCanvas();
    draw();
  }
}

async function loadState() {
  PT.st = await val(sb.rpc('pt2_state'));
  PT.best = PT.st.best || 0;
}
async function loadBoard() {
  PT.board = (await val(sb.rpc('pt2_leaderboard', { p_limit: 50 }))) || [];
}

document.addEventListener('click', async e => {
  const tab = e.target.closest('[data-tab]');
  if (tab) {
    PT.tab = tab.dataset.tab;
    if (PT.tab === 'board') await loadBoard();
    return paint();
  }
  const el = e.target.closest('[data-a]');
  if (!el || PT.busy) return;
  const a = el.dataset.a;
  if (a === 'start') return startRun();
  if (a === 'resume') return pauseRun(false);
  if (a === 'toggle') {
    PT.busy = true;
    try {
      await val(sb.rpc('pt2_set_open', { p_open: !PT.st.open }));
      await loadState(); paint(); toast(PT.st.open ? 'Игра открыта для всех' : 'Игра закрыта для всех');
    } catch (err) { toast(ru(err)); }
    finally { PT.busy = false; }
  }
});

/* Управление: мышь, касание, стрелки */
document.addEventListener('pointermove', e => {
  const cv = $('#pt-cv');
  if (!cv || !PT.run || PT.run.over || PT.paused) return;
  const rc = cv.getBoundingClientRect();
  PT.run.tx = ((e.clientX - rc.left) / rc.width) * W;
});
document.addEventListener('pointerdown', e => {
  if (e.target.id === 'pt-cv' && !PT.run) startRun();
});
document.addEventListener('keydown', e => {
  if (e.key === 'ArrowLeft' || e.key === 'a') PT.keys.left = true;
  if (e.key === 'ArrowRight' || e.key === 'd') PT.keys.right = true;
  if ((e.key === ' ' || e.key === 'Enter') && !PT.run) { e.preventDefault(); startRun(); }
  if (e.key === 'p' || e.key === 'Escape') pauseRun(!PT.paused);
});
document.addEventListener('keyup', e => {
  if (e.key === 'ArrowLeft' || e.key === 'a') PT.keys.left = false;
  if (e.key === 'ArrowRight' || e.key === 'd') PT.keys.right = false;
});
document.addEventListener('visibilitychange', () => { if (document.hidden) pauseRun(true); });

async function init() {
  applyTheme();
  const { data: { session } } = await sb.auth.getSession();
  if (!session) {
    $('#app').innerHTML = loginGateHTML('pt2', 'Новогодняя PT2', 'Войдите в аккаунт Quik, чтобы играть.');
    return;
  }
  await loadState();
  paint();
  /* Раз в 20 секунд проверяем, открыл ли Создатель игру, без перезагрузки страницы */
  PT.poll = setInterval(async () => {
    if (PT.run && !PT.run.over) return;
    const was = PT.st.available;
    try { await loadState(); } catch (e) { return; }
    if (was !== PT.st.available || PT.st.is_creator) paint();
  }, 20000);
}
init().catch(e => toast(ru(e)));
