/* Открытие подарков.
   Комбинированный подарок → обычный подарок → (с шансом 10%) улучшение за 5 тапов → приз.
   Анимация в духе звёздных дропов Brawl Stars: тряска, вспышка, лучи, частицы, карточка приза.
   Звуки синтезируются в браузере (Web Audio), внешних файлов нет. Все шансы и призы считает сервер.
   Использование: GIFTS.openCombined(boxId, done) и GIFTS.openUnit(unit, done). done вызывается при закрытии. */

const GIFT_ART = {
  common:   'gift-common.png',
  rare:     'gift-rare.png',
  epic:     'gift-epic.png',
  mythic:   'gift-mythic.png',
  combined: 'gift-combined.png',
};
const TIER_TITLE = { common: 'Обычный подарок', rare: 'Редкий подарок' };
const RARITY_NAME = { common: 'Обычный', rare: 'Редкий', epic: 'Эпический', mythic: 'Мифический' };
const RARITY_COLOR = { common: '#ffd76a', rare: '#7b61ff', epic: '#38e1ff', mythic: '#ff5fa2' };

/* ---------- звуки ---------- */
const SFX = (() => {
  let ctx = null;
  let on = localStorage.getItem('quik_sfx') !== '0';

  function ac() {
    try {
      if (!ctx) {
        const C = window.AudioContext || window.webkitAudioContext;
        if (!C) return null;
        ctx = new C();
      }
      if (ctx.state === 'suspended') ctx.resume();
      return ctx;
    } catch (e) { return null; }
  }
  function tone(f, d, { type = 'sine', vol = 0.2, at = 0, to = null } = {}) {
    const c = ac(); if (!c || !on) return;
    const t = c.currentTime + at;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + d);
    o.connect(g); g.connect(c.destination);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.start(t); o.stop(t + d + 0.05);
  }
  function noise(d, { vol = 0.2, at = 0, hp = 600, sweep = null } = {}) {
    const c = ac(); if (!c || !on) return;
    const t = c.currentTime + at, len = Math.floor(c.sampleRate * d);
    const buf = c.createBuffer(1, len, c.sampleRate), data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    src.buffer = buf;
    f.type = 'highpass';
    f.frequency.setValueAtTime(hp, t);
    if (sweep) f.frequency.exponentialRampToValueAtTime(sweep, t + d);
    src.connect(f); f.connect(g); g.connect(c.destination);
    g.gain.setValueAtTime(vol, t);
    src.start(t);
  }

  return {
    get on() { return on; },
    toggle() { on = !on; localStorage.setItem('quik_sfx', on ? '1' : '0'); return on; },
    unlock() { ac(); },
    tap() { tone(880, 0.07, { type: 'triangle', vol: 0.18 }); },
    shake(step) { tone(70 + step * 14, 0.12, { type: 'sawtooth', vol: 0.07 }); },
    burst() {
      noise(0.6, { vol: 0.5, hp: 300, sweep: 4000 });
      tone(180, 0.5, { type: 'sawtooth', vol: 0.16, to: 1400 });
    },
    /* Тап по экрану: высота растёт с каждым тапом, чтобы было видно прогресс на слух */
    tapPitch(n) {
      tone(520 + n * 110, 0.09, { type: 'square', vol: 0.13 });
      noise(0.05, { vol: 0.12, hp: 2000 });
    },
    /* Улучшение: восходящий свип и аккорд */
    upgrade() {
      tone(300, 0.35, { type: 'sawtooth', vol: 0.15, to: 1200 });
      noise(0.4, { vol: 0.3, hp: 2500, sweep: 9000 });
      [1047, 1319, 1568].forEach((f, i) => tone(f, 0.25, { type: 'triangle', vol: 0.2, at: 0.12 + i * 0.06 }));
    },
    reveal(rarity) {
      const notes = rarity === 'mythic' ? [784, 988, 1175, 1568, 1976]
        : rarity === 'epic' || rarity === 'rare' ? [659, 784, 988, 1319]
        : [523, 659, 784];
      notes.forEach((f, i) => tone(f, 0.3, { type: 'triangle', vol: 0.2, at: i * 0.07 }));
      if (rarity !== 'common') noise(0.4, { vol: 0.12, at: 0.05, hp: 3000, sweep: 9000 });
    },
  };
})();

/* ---------- каркас экрана ---------- */
function overlay() {
  const el = document.createElement('div');
  el.className = 'gf-overlay';
  el.innerHTML = `<canvas class="gf-canvas"></canvas>
    <div class="gf-top"><button class="gf-mute" type="button" title="Звук">${SFX.on ? '🔊' : '🔇'}</button></div>`;
  document.body.appendChild(el);
  requestAnimationFrame(() => el.classList.add('in'));
  el.querySelector('.gf-mute').onclick = e => {
    e.stopPropagation();
    SFX.unlock();
    e.currentTarget.textContent = SFX.toggle() ? '🔊' : '🔇';
  };
  return el;
}

/* Частицы на canvas: брызги при вспышке и при улучшении */
function particles(el) {
  const cv = el.querySelector('.gf-canvas');
  const dpr = window.devicePixelRatio || 1;
  const ctx = cv.getContext('2d');
  const colors = ['#ffd76a', '#ff5fa2', '#7b61ff', '#38e1ff', '#ffffff'];
  let parts = [], raf = null, running = true;

  const resize = () => { cv.width = innerWidth * dpr; cv.height = innerHeight * dpr; };
  resize();
  addEventListener('resize', resize);

  function spawn(n) {
    const x = innerWidth / 2, y = innerHeight * 0.42;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = 3 + Math.random() * 9;
      parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 2, life: 1,
        r: 2 + Math.random() * 4, c: colors[i % colors.length] });
    }
  }
  function loop() {
    if (!running) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    parts = parts.filter(p => p.life > 0);
    for (const p of parts) {
      p.x += p.vx; p.y += p.vy; p.vy += 0.18; p.vx *= 0.99; p.life -= 0.016;
      ctx.globalAlpha = Math.max(p.life, 0);
      ctx.fillStyle = p.c;
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalAlpha = 1;
    raf = requestAnimationFrame(loop);
  }
  loop();
  return {
    spawn,
    stop() { running = false; cancelAnimationFrame(raf); removeEventListener('resize', resize); },
  };
}

/* Сцена: оверлей с панелью под результат */
function stage() {
  const el = overlay();
  el.insertAdjacentHTML('beforeend', `<div class="gf-stage"><div class="gf-rays"></div><div class="gf-panel"></div></div>`);
  const st = {
    el,
    fx: particles(el),
    stageEl: el.querySelector('.gf-stage'),
    panel: el.querySelector('.gf-panel'),
    skip: false,
  };
  el.addEventListener('pointerdown', e => { if (!e.target.closest('button')) st.skip = true; });
  st.close = () => {
    st.fx.stop();
    el.classList.remove('in');
    setTimeout(() => el.remove(), 260);
  };
  return st;
}

/* Вступление: коробка трясётся, лопается вспышкой. Нажатие пропускает паузы. */
async function intro(st, art) {
  const box = document.createElement('img');
  box.className = 'gf-box gf-shake';
  box.src = art;
  box.alt = '';
  st.stageEl.insertBefore(box, st.panel);
  for (let i = 0; i < 10 && !st.skip; i++) {
    SFX.shake(i);
    await sleep(130 - i * 7);
  }
  box.classList.remove('gf-shake');
  box.classList.add('gf-burst');
  SFX.burst();
  st.fx.spawn(110);
  st.stageEl.classList.add('flash');
  await sleep(st.skip ? 120 : 420);
  box.remove();
  st.stageEl.classList.remove('flash');
}

function prizeHTML(r) {
  const rc = RARITY_COLOR[r.rarity] || RARITY_COLOR.common;
  const isNft = r.kind === 'nft' && r.nft;
  const art = isNft
    ? nftArt(r.nft, 'gf-prize-art')
    : `<img class="gf-prize-art" src="${r.kind === 'crystals' ? 'crystal.png' : 'coin.png'}" alt="">`;
  const head = isNft ? 'Вам выпал NFT!' : 'Приз получен';
  const title = isNft ? `${NFT_TITLE[r.nft] || r.title}${r.serial ? ' · #' + r.serial : ''}` : r.title;
  return `<div class="gf-prize-card" style="--rc:${rc}">
      <span class="gf-rarity">${RARITY_NAME[r.rarity] || ''}</span>
      ${art}
      <h2>${head}</h2>
      <p class="gf-title">${esc(title)}</p>
      <p class="gf-bal">Баланс: ${COIN_IMG} ${r.coins ?? 0} · ${CRYS_IMG} ${r.crystals ?? 0}</p>
      <button class="btn gf-close" type="button">Супер</button>
    </div>`;
}

async function showPrize(st, r, done) {
  SFX.reveal(r.rarity);
  st.fx.spawn(50);
  st.panel.classList.remove('gf-hide');
  st.panel.innerHTML = prizeHTML(r);
  st.panel.querySelector('.gf-close').onclick = () => {
    st.close();
    if (done) done(r);
  };
}

/* Обычный подарок. Тап по экрану (как в звёздных дропах Brawl Stars):
   улучшаемый — каждый тап двигает прогресс к улучшению (5 тапов), растёт тряска и звук;
   обычный или уже улучшенный — тап открывает приз. Кнопки «Открыть» и «Позже» работают всегда. */
function unitPanel(st, unit, done) {
  const s = { ...unit, pending: 0, busy: false };
  const p = st.panel;
  let chain = Promise.resolve();          // запросы тапов идут по очереди, без потерь
  const canUpgrade = () => s.upgradable && !s.upgraded;
  const shownTaps = () => Math.min(5, s.taps + s.pending);

  const draw = () => {
    const up = canUpgrade();
    const taps = shownTaps();
    p.innerHTML = `<div class="gf-unit gf-amp-${Math.min(4, taps)}">
        <div class="gf-boxwrap"><img class="gf-unit-box ${up ? 'gf-tappable' : ''}" src="${GIFT_ART[s.tier] || GIFT_ART.common}" alt=""></div>
        <h2>${s.upgraded ? 'Редкий подарок' : (TIER_TITLE[s.tier] || 'Подарок')}</h2>
        <p class="gf-sub">${s.upgraded
          ? 'Улучшен! Тапните по экрану, чтобы открыть приз.'
          : up ? '✨ Тапайте по экрану: 5 тапов улучшат подарок. Или откройте сразу.'
          : 'Тапните по экрану, чтобы открыть приз.'}</p>
        ${up ? `<div class="gf-bar"><i style="width:${(taps / 5) * 100}%"></i></div><p class="gf-count">${taps} / 5</p>` : ''}
        <div class="gf-acts">
          <button class="btn gf-open" type="button">Открыть</button>
          <button class="sm-g gf-later" type="button">Позже</button>
        </div>
      </div>`;
    p.querySelector('.gf-open').onclick = openNow;
    p.querySelector('.gf-later').onclick = () => { st.close(); if (done) done(); };
  };

  /* Улучшение: вспышка на весь экран, коробка становится редкой и «вырастает» */
  function evolveFx() {
    const flash = document.createElement('div');
    flash.className = 'gf-flashbg';
    st.el.appendChild(flash);
    setTimeout(() => flash.remove(), 700);
    const wrap = p.querySelector('.gf-boxwrap');
    if (wrap) wrap.classList.add('gf-evolve');
  }

  /* Отклик на тап: звук, тряска коробки и экрана, искры */
  function kick(n) {
    SFX.tapPitch(n);
    st.fx.spawn(6 + n * 4);
    const wrap = p.querySelector('.gf-boxwrap');
    if (wrap) { wrap.classList.remove('gf-squish'); void wrap.offsetWidth; wrap.classList.add('gf-squish'); }
    st.stageEl.classList.remove('gf-quake'); void st.stageEl.offsetWidth; st.stageEl.classList.add('gf-quake');
  }

  function tapUpgrade() {
    if (shownTaps() >= 5) return;
    s.pending++;
    draw();
    kick(shownTaps());
    chain = chain.then(async () => {
      try {
        const r = await val(sb.rpc('gift_unit_tap', { p_id: s.id }));
        s.taps = r.taps; s.tier = r.tier; s.upgraded = r.upgraded; s.upgradable = r.upgradable;
        if (s.upgraded) {
          s.pending = 0;
          SFX.upgrade();
          st.fx.spawn(120);
          draw();
          evolveFx();
          return;
        } else {
          s.pending = Math.max(0, s.pending - 1);
        }
      } catch (err) {
        s.pending = 0;
        toast(ru(err));
      }
      draw();
    });
  }

  async function openNow() {
    if (s.busy) return;
    s.busy = true;
    await chain;                           // дождаться последних тапов, иначе прогресс потеряется
    st.skip = false;                       // тап, которым открыли, не должен пропускать тряску
    const art = GIFT_ART[s.tier] || GIFT_ART.common;
    const rp = val(sb.rpc('gift_unit_open', { p_id: s.id }));
    rp.catch(() => {});
    p.classList.add('gf-hide');
    try {
      await intro(st, art);
      const r = await rp;
      await showPrize(st, r, done);
    } catch (err) {
      p.classList.remove('gf-hide');
      toast(ru(err));
      s.busy = false;
    }
  }

  /* Тап по любому месту экрана, кроме кнопок */
  st.el.addEventListener('pointerdown', e => {
    if (e.target.closest('button') || s.busy) return;
    if (canUpgrade()) tapUpgrade();
    else openNow();
  });

  draw();
}

/* Открыть комбинированный подарок: вступление с ним, затем обычный подарок */
async function openCombined(boxId, done) {
  SFX.unlock();
  await loadNftCatalog();
  const st = stage();
  const rp = val(sb.rpc('open_combined', { p_box: boxId }));
  rp.catch(() => {});
  await intro(st, GIFT_ART.combined);
  try {
    const unit = await rp;
    unitPanel(st, unit, done);
  } catch (err) {
    st.close();
    toast(ru(err));
    if (done) done();
  }
}

/* Открыть обычный подарок, который уже лежит в инвентаре */
async function openUnit(unit, done) {
  SFX.unlock();
  await loadNftCatalog();
  const st = stage();
  unitPanel(st, unit, done);
}

const GIFTS = { openCombined, openUnit };
