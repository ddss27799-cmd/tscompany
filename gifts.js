/* Открытие подарков.
   Комбинированный подарок → обычный подарок → (с шансом 10%) улучшение за 5 тапов → приз.
   Анимация в духе звёздных дропов Brawl Stars: тряска, вспышка, лучи, частицы, карточка приза.
   Звуки синтезируются в браузере (Web Audio), внешних файлов нет. Все шансы и призы считает сервер.
   Использование: GIFTS.openCombined(boxId, done) и GIFTS.openUnit(unit, done). done вызывается при закрытии. */

/* Ступени редкости: цвет подписи и фона, название, картинка коробки */
const TIER_INFO = {
  common:    { name: 'Обычный',     color: '#9aa3b8', art: 'gift-common.png' },
  rare:      { name: 'Редкий',      color: '#3ddc4a', art: 'gift-rare.png' },
  superrare: { name: 'Сверхредкий', color: '#3aa0ff', art: 'gift-epic.png' },
  epic:      { name: 'Эпический',   color: '#b25cff', art: 'gift-epic.png' },
  mythic:    { name: 'Мифический',  color: '#ff3d6b', art: 'gift-mythic.png' },
  legendary: { name: 'Легендарный', color: '#ffd21a', art: 'gift-mythic.png' },
  hacker:          { name: 'Hacker',          color: '#3dff7a', art: 'gift-hacker.png' },
  secret:          { name: 'Secret',          color: '#b57bff', art: 'gift-secret.png' },
  divine:          { name: 'Divine',          color: '#fff3b0', art: 'gift-divine.png' },
  ultra_legendary: { name: 'Ultra Legendary', color: '#ff7ad9', art: 'gift-ultra.png' },
};
const GIFT_ART = Object.fromEntries(Object.entries(TIER_INFO).map(([k, v]) => [k, v.art]));
GIFT_ART.combined = 'gift-combined.png';
const RARITY_NAME = Object.fromEntries(Object.entries(TIER_INFO).map(([k, v]) => [k, v.name]));
const RARITY_COLOR = Object.fromEntries(Object.entries(TIER_INFO).map(([k, v]) => [k, v.color]));
/* Картинка подарка: своя у кейса создателя, иначе по текущей редкости */
const artOf = u => u.image || GIFT_ART[u.tier] || GIFT_ART.common;

/* ---------- звуки ---------- */
/* Звуковые темы: создатель выбирает тему для своего кейса. Каждая звучит по-своему.
   Звуки синтезируются в браузере (Web Audio), файлов нет. */
const SOUND_THEMES = {
  classic: { name: 'Классика',
    tap: { f: 520, step: 110, type: 'square' }, up: { f: 300, step: 60, type: 'sawtooth' },
    shake: { f: 70, type: 'sawtooth' }, burst: { type: 'sawtooth', base: 180, hp: 300 },
    notes: { common: [523, 659, 784], high: [659, 784, 988, 1319], top: [784, 988, 1175, 1568, 1976] } },
  crystal: { name: 'Кристалл',
    tap: { f: 1100, step: 140, type: 'sine' }, up: { f: 700, step: 90, type: 'triangle' },
    shake: { f: 300, type: 'sine' }, burst: { type: 'sine', base: 900, hp: 2500 },
    notes: { common: [1047, 1319, 1568], high: [1319, 1568, 2093, 2637], top: [1568, 2093, 2637, 3136, 4186] } },
  thunder: { name: 'Гром',
    tap: { f: 140, step: 30, type: 'sawtooth' }, up: { f: 90, step: 40, type: 'square' },
    shake: { f: 50, type: 'sawtooth' }, burst: { type: 'sawtooth', base: 60, hp: 80 },
    notes: { common: [220, 262, 330], high: [262, 330, 392, 523], top: [330, 392, 523, 659, 784] } },
  royal: { name: 'Королевский',
    tap: { f: 660, step: 90, type: 'triangle' }, up: { f: 440, step: 70, type: 'triangle' },
    shake: { f: 120, type: 'triangle' }, burst: { type: 'triangle', base: 330, hp: 400 },
    notes: { common: [392, 494, 587], high: [494, 587, 740, 988], top: [587, 740, 988, 1175, 1480] } },
};

const SFX = (() => {
  let ctx = null;
  let on = localStorage.getItem('quik_sfx') !== '0';
  let T = SOUND_THEMES.classic;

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
  /* Нота с лёгким хором: вторая волна чуть расстроена, звук «полнее» */
  function osc(f, d, { type = 'sine', vol = 0.2, at = 0, to = null } = {}) {
    const c = ac(); if (!c || !on) return;
    const t = c.currentTime + at;
    const g = c.createGain();
    g.connect(c.destination);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    [0, 7].forEach(detune => {
      const o = c.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(f, t);
      if (to) o.frequency.exponentialRampToValueAtTime(to, t + d);
      o.detune.value = detune;
      o.connect(g);
      o.start(t); o.stop(t + d + 0.05);
    });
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
  const tierKey = rarity => ['mythic', 'legendary', 'hacker', 'secret', 'divine', 'ultra_legendary'].includes(rarity) ? 'top'
    : ['rare', 'superrare', 'epic'].includes(rarity) ? 'high' : 'common';

  return {
    get on() { return on; },
    toggle() { on = !on; localStorage.setItem('quik_sfx', on ? '1' : '0'); return on; },
    unlock() { ac(); },
    setTheme(name) { T = SOUND_THEMES[name] || SOUND_THEMES.classic; },
    tap() { osc(T.tap.f, 0.07, { type: 'triangle', vol: 0.18 }); },
    tapPitch(n) {
      osc(T.tap.f + n * T.tap.step, 0.09, { type: T.tap.type, vol: 0.13 });
      noise(0.05, { vol: 0.12, hp: 2000 });
    },
    shake(step) { osc(T.shake.f + step * 14, 0.12, { type: T.shake.type, vol: 0.07 }); },
    /* Вспышка: шум-свип, тон и низкий «бум» */
    burst() {
      noise(0.6, { vol: 0.5, hp: T.burst.hp, sweep: 4000 });
      osc(T.burst.base, 0.5, { type: T.burst.type, vol: 0.16, to: T.burst.base * 8 });
      osc(60, 0.6, { type: 'sine', vol: 0.3, to: 30 });
    },
    /* Повышение редкости: подъём тона растёт с каждой ступенью, потом аккорд */
    upgrade(level = 1) {
      const f = T.up.f + level * T.up.step;
      osc(f, 0.35, { type: T.up.type, vol: 0.15, to: f * 3 });
      noise(0.4, { vol: 0.25, hp: 2500, sweep: 9000 });
      T.notes.high.slice(0, 3).forEach((n, i) => osc(n, 0.25, { type: 'triangle', vol: 0.18, at: 0.12 + i * 0.06 }));
    },
    /* Приз: нарастающая мелодия по редкости, у мифических и легендарных — басовый акцент */
    reveal(rarity) {
      const key = tierKey(rarity);
      T.notes[key].forEach((f, i) => osc(f, 0.3, { type: 'triangle', vol: 0.2, at: i * 0.07 }));
      if (key !== 'common') noise(0.4, { vol: 0.12, at: 0.05, hp: 3000, sweep: 9000 });
      if (key === 'top') osc(T.notes.top[0] / 2, 1.2, { type: 'sine', vol: 0.25 });
    },
    /* Предпрослушивание темы (для создателя) */
    preview(name) {
      const prev = T;
      T = SOUND_THEMES[name] || SOUND_THEMES.classic;
      this.tapPitch(3);
      setTimeout(() => this.upgrade(3), 300);
      setTimeout(() => this.reveal('legendary'), 700);
      setTimeout(() => { T = prev; }, 1900);
    },
  };
})();

/* ---------- каркас экрана ---------- */
function overlay() {
  const el = document.createElement('div');
  el.className = 'gf-overlay';
  el.style.setProperty('--tc', TIER_INFO.common.color);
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

/* Обычный подарок. Без кнопок, как в звёздных дропах Brawl Stars:
   тап по экрану двигает прогресс; каждые 5 тапов редкость повышается, после повышения
   может быть следующее (решает сервер). Когда повышать больше нечего, тап забирает приз.
   Кнопка ✕ закрывает подарок без открытия (он останется в инвентаре). */
function unitPanel(st, unit, done) {
  const s = { ...unit, busy: false, hits: 0 };
  const p = st.panel;
  let chain = Promise.resolve();          // запросы тапов идут по очереди, без потерь

  const tierEl = document.createElement('div');
  tierEl.className = 'gf-tier';
  st.el.appendChild(tierEl);
  st.el.querySelector('.gf-top').insertAdjacentHTML('beforeend', '<button class="gf-mute gf-x" type="button" title="Закрыть">✕</button>');
  st.el.querySelector('.gf-x').onclick = e => { e.stopPropagation(); st.close(); if (done) done(); };

  const setTier = (t, pop) => {
    st.el.style.setProperty('--tc', (TIER_INFO[t] || TIER_INFO.common).color);
    tierEl.textContent = (TIER_INFO[t] || TIER_INFO.common).name;
    tierEl.classList.remove('gf-tier-pop');
    if (pop) { void tierEl.offsetWidth; tierEl.classList.add('gf-tier-pop'); }
  };

  const draw = (evolve = false) => {
    p.innerHTML = `<div class="gf-unit gf-amp-${Math.min(4, s.taps || 0)}">
        <div class="gf-boxwrap ${evolve ? 'gf-evolve' : ''}"><img class="gf-unit-box ${s.upgradable ? 'gf-tappable' : ''}" src="${artOf(s)}" alt=""></div>
        <p class="gf-hint">${s.upgradable ? 'Тапайте по экрану' : 'Тапните, чтобы забрать приз'}</p>
      </div>`;
  };

  /* Отклик на тап: звук, сжатие коробки, тряска экрана, искры */
  function kick() {
    SFX.tapPitch(((s.hits - 1) % 5) + 1);
    st.fx.spawn(6 + ((s.hits - 1) % 5) * 4);
    const wrap = p.querySelector('.gf-boxwrap');
    if (wrap) { wrap.classList.remove('gf-squish'); void wrap.offsetWidth; wrap.classList.add('gf-squish'); }
    st.stageEl.classList.remove('gf-quake'); void st.stageEl.offsetWidth; st.stageEl.classList.add('gf-quake');
  }

  /* Повышение редкости: вспышка в цвете новой ступени, подпись, коробка «вырастает» */
  function tierUpFx() {
    SFX.upgrade(s.upgrades);
    setTier(s.tier, true);
    const flash = document.createElement('div');
    flash.className = 'gf-flashbg';
    st.el.appendChild(flash);
    setTimeout(() => flash.remove(), 700);
    st.fx.spawn(140);
    draw(true);
  }

  async function openNow() {
    if (s.busy) return;
    s.busy = true;
    await chain;                           // дождаться последних тапов
    st.skip = false;                       // тап, которым открыли, не должен пропускать тряску
    tierEl.remove();
    st.el.querySelector('.gf-x')?.remove();
    const rp = val(sb.rpc('gift_unit_open', { p_id: s.id }));
    rp.catch(() => {});
    p.classList.add('gf-hide');
    try {
      await intro(st, artOf(s));
      const r = await rp;
      await showPrize(st, r, done);
    } catch (err) {
      p.classList.remove('gf-hide');
      toast(ru(err));
      s.busy = false;
    }
  }

  function tap() {
    if (s.busy) return;
    if (!s.upgradable) return openNow();
    s.hits++;
    kick();
    chain = chain.then(async () => {
      try {
        const r = await val(sb.rpc('gift_unit_tap', { p_id: s.id }));
        s.taps = r.taps; s.tier = r.tier; s.upgrades = r.upgrades; s.upgraded = r.upgraded;
        s.upgradable = r.upgradable;
        if (r.tier_up) tierUpFx();
        else {
          const img = p.querySelector('.gf-unit-box');
          const unit = p.querySelector('.gf-unit');
          if (img) img.className = `gf-unit-box ${s.upgradable ? 'gf-tappable' : ''}`;
          if (unit) unit.className = `gf-unit gf-amp-${Math.min(4, s.taps)}`;
        }
        if (!s.upgradable) p.querySelector('.gf-hint') && (p.querySelector('.gf-hint').textContent = 'Тапните, чтобы забрать приз');
      } catch (err) {
        if (s.upgradable) toast(ru(err));  // после последнего повышения лишние тапы сервер отклоняет молча
      }
    });
  }

  setTier(s.tier, false);
  draw();
  /* Тап по любому месту экрана, кроме кнопок */
  st.el.addEventListener('pointerdown', e => {
    if (e.target.closest('button')) return;
    tap();
  });
}

/* Открыть комбинированный подарок: вступление с ним, затем обычный подарок */
async function openCombined(boxId, done) {
  SFX.unlock();
  SFX.setTheme('classic');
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
  SFX.setTheme(unit.sfx || 'classic');
  await loadNftCatalog();
  const st = stage();
  unitPanel(st, unit, done);
}

const GIFTS = { openCombined, openUnit };
