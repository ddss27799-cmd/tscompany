/* 3D-мир Quik.
   • Игроки — кубики с ником. Ходят по карте, стоят на блоках, сталкиваются с ними.
   • Создатель — огромный куб с двумя руками. Руки следуют за курсором (на телефоне за пальцем).
     Правая рука берёт игрока, блоки ставятся на сетку и сохраняются в базе.
   • Обнулить мир: блоки удаляются, захваченные отпускаются, все возвращаются в центр.
   Синхронизация позиций — через Supabase Realtime (broadcast). Награды и блоки проверяет сервер. */

const WD = {
  me: null, creator: false, ch: null, raf: 0, last: 0,
  scene: null, cam: null, ren: null, ray: null, plane: null,
  blocks: new Map(),    // "x,y,z" -> mesh
  heights: new Map(),   // "x,z" -> высота столба блоков
  others: new Map(),    // id -> {group, role, name, x,y,z, ax,az, seen, heldBy, big}
  keys: {}, joy: null,
  p: { x: 0, y: 0, z: 0 },
  heldBy: null,         // кто держит меня
  holding: null,        // кого держу я (создатель)
  aim: { x: 0, z: 0 },
  color: '#ff5d7a',
  lastPos: 0, lastCarry: 0, creatorSeen: 0,
  hands: null, creatorGroup: null, myGroup: null,
};
const PALETTE = ['#ff5d7a', '#ffd76a', '#3fd58f', '#5b8cff', '#b57bff', '#ffffff'];
const LIMIT = 38, REACH = 9, GRAB_R = 3.2, SPEED_P = 5.5, SPEED_C = 9, STEP = 1.2, CREATOR_SIZE = 4;

const $q = s => document.querySelector(s);
const hashColor = id => { let h = 0; for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) | 0; return `hsl(${Math.abs(h) % 360},70%,60%)`; };
const cellKey = (x, z) => `${x},${z}`;
const blockKey = (x, y, z) => `${x},${y},${z}`;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const groundAt = (x, z) => WD.heights.get(cellKey(Math.round(x), Math.round(z))) || 0;

/* ---------- Сцена ---------- */
function initScene() {
  const canvas = $q('#w3d');
  WD.ren = new THREE.WebGLRenderer({ canvas, antialias: true });
  WD.ren.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  WD.scene = new THREE.Scene();
  WD.scene.background = new THREE.Color(0x0e0b24);
  WD.scene.fog = new THREE.Fog(0x0e0b24, 60, 150);
  WD.cam = new THREE.PerspectiveCamera(55, 1, 0.1, 400);
  WD.scene.add(new THREE.HemisphereLight(0xdcd6ff, 0x221b44, 0.9));
  const sun = new THREE.DirectionalLight(0xffffff, 0.7);
  sun.position.set(20, 40, 10);
  WD.scene.add(sun);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(120, 120), new THREE.MeshStandardMaterial({ color: 0x1d1a44, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2;
  WD.scene.add(ground);
  WD.scene.add(new THREE.GridHelper(120, 120, 0x3b2f7a, 0x25204f));
  WD.plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  WD.ray = new THREE.Raycaster();
  WD.hands = { L: cube(0xffd76a, 1.3), R: cube(0xffd76a, 1.3) };
  WD.scene.add(WD.hands.L, WD.hands.R);
  WD.hands.L.visible = WD.hands.R.visible = false;
  resize();
  window.addEventListener('resize', resize);
}
function resize() {
  const w = window.innerWidth, h = window.innerHeight;
  WD.ren.setSize(w, h, false);
  WD.cam.aspect = w / h;
  WD.cam.updateProjectionMatrix();
}
function cube(color, size) {
  return new THREE.Mesh(new THREE.BoxGeometry(size, size, size), new THREE.MeshStandardMaterial({ color, roughness: 0.5 }));
}
function nameSprite(text, color) {
  const c = document.createElement('canvas');
  c.width = 256; c.height = 64;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(10,8,30,.75)';
  g.beginPath();
  g.roundRect ? g.roundRect(4, 8, 248, 48, 16) : g.rect(4, 8, 248, 48);
  g.fill();
  g.fillStyle = color || '#ffffff';
  g.font = '600 26px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(String(text).slice(0, 18), 128, 32);
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false }));
  sp.scale.set(2.4, 0.6, 1);
  return sp;
}
function avatar(color, size, name, role) {
  const g = new THREE.Group();
  const body = cube(color, size);
  body.position.y = size / 2;
  g.add(body);
  if (size > 2) {
    /* лицо и корона у великана */
    const eye = (x) => { const e = cube(0xffffff, 0.5); e.position.set(x, size * 0.7, size / 2 + 0.05); g.add(e); };
    eye(-0.9); eye(0.9);
    const crown = cube(0xffd76a, 1.4); crown.position.y = size + 0.7; g.add(crown);
  }
  const label = nameSprite(role === 'creator' ? '👑 ' + name : name, role === 'creator' ? '#ff8a99' : '#ffffff');
  label.position.y = size + (size > 2 ? 2.2 : 1.2);
  g.add(label);
  WD.scene.add(g);
  return g;
}

/* ---------- Блоки ---------- */
function addBlock(x, y, z, color) {
  const k = blockKey(x, y, z);
  if (WD.blocks.has(k)) return;
  const m = cube(color, 1);
  m.position.set(x, y + 0.5, z);
  WD.scene.add(m);
  WD.blocks.set(k, m);
  const ck = cellKey(x, z);
  WD.heights.set(ck, Math.max(WD.heights.get(ck) || 0, y + 1));
}
function removeBlock(x, y, z) {
  const k = blockKey(x, y, z);
  const m = WD.blocks.get(k);
  if (m) { WD.scene.remove(m); m.geometry.dispose(); m.material.dispose(); WD.blocks.delete(k); }
  /* пересчёт столба */
  let h = 0;
  while (WD.blocks.has(blockKey(x, h, z))) h++;
  if (h) WD.heights.set(cellKey(x, z), h); else WD.heights.delete(cellKey(x, z));
}
function clearBlocks() {
  for (const m of WD.blocks.values()) { WD.scene.remove(m); m.geometry.dispose(); m.material.dispose(); }
  WD.blocks.clear();
  WD.heights.clear();
}

/* ---------- Движение и столкновения ---------- */
function canStand(nx, nz, fromY) {
  return groundAt(nx, nz) - fromY <= STEP;
}
function moveMe(dt, mx, mz) {
  const p = WD.p;
  if (WD.heldBy) return;
  const sp = WD.creator ? SPEED_C : SPEED_P;
  if (WD.creator) {
    p.x = clamp(p.x + mx * sp * dt, -LIMIT, LIMIT);
    p.z = clamp(p.z + mz * sp * dt, -LIMIT, LIMIT);
    p.y = 0;
    return;
  }
  const nx = clamp(p.x + mx * sp * dt, -LIMIT, LIMIT);
  const nz = clamp(p.z + mz * sp * dt, -LIMIT, LIMIT);
  if (canStand(nx, p.z, p.y)) p.x = nx;
  if (canStand(p.x, nz, p.y)) p.z = nz;
  const g = groundAt(p.x, p.z);
  p.y = p.y > g ? Math.max(g, p.y - 12 * dt) : g;
}

/* ---------- Сеть ---------- */
function send(payload) {
  if (WD.ch) WD.ch.send({ type: 'broadcast', event: 'm', payload });
}
function onMsg(m) {
  if (!m || !m.t) return;
  switch (m.t) {
    case 'pos': {
      if (m.id === WD.me.id) return;
      let o = WD.others.get(m.id);
      if (!o) {
        const big = m.role === 'creator';
        o = { group: avatar(big ? 0xff3347 : hashColor(m.id), big ? CREATOR_SIZE : 1, m.name, m.role), role: m.role, name: m.name, x: m.x, y: m.y, z: m.z, ax: 0, az: 0, seen: 0, heldBy: null, big };
        o.group.position.set(m.x, m.y, m.z);
        WD.others.set(m.id, o);
      }
      if (o.heldBy) return;   /* пока держат, позицию даёт сообщение carry */
      o.x = m.x; o.y = m.y; o.z = m.z; o.seen = Date.now();
      if (m.role === 'creator') { o.ax = m.ax; o.az = m.az; WD.creatorSeen = Date.now(); }
      return;
    }
    case 'carry': {
      if (m.target === WD.me.id) {
        WD.heldBy = m.holder;
        WD.p.x = m.x; WD.p.y = m.y; WD.p.z = m.z;
        return;
      }
      const o = WD.others.get(m.target);
      if (o) { o.heldBy = m.holder; o.x = m.x; o.y = m.y; o.z = m.z; o.seen = Date.now(); }
      return;
    }
    case 'release': {
      if (m.target === WD.me.id) {
        WD.heldBy = null;
        WD.p.y = groundAt(WD.p.x, WD.p.z);
      }
      const o = WD.others.get(m.target);
      if (o) o.heldBy = null;
      return;
    }
    case 'block': addBlock(m.x, m.y, m.z, m.color); return;
    case 'unblock': removeBlock(m.x, m.y, m.z); return;
    case 'clear': resetWorld(false); return;
  }
}
function sendPos(now) {
  if (WD.heldBy || now - WD.lastPos < 120) return;
  WD.lastPos = now;
  const p = WD.p;
  send({ t: 'pos', id: WD.me.id, name: WD.me.display_name || WD.me.username, role: WD.me.role,
         x: p.x, y: p.y, z: p.z, ax: WD.aim.x, az: WD.aim.z });
}
function sendCarry(now, target) {
  if (now - WD.lastCarry < 90) return;
  WD.lastCarry = now;
  const h = handRPos();
  send({ t: 'carry', holder: WD.me.id, target, x: h.x, y: 2.4, z: h.z });
}

/* ---------- Руки создателя ---------- */
function aimClamped() {
  const dx = WD.aim.x - WD.p.x, dz = WD.aim.z - WD.p.z;
  const d = Math.hypot(dx, dz) || 1;
  const k = Math.min(1, REACH / d);
  return { x: WD.p.x + dx * k, z: WD.p.z + dz * k };
}
function handRPos() {
  const a = aimClamped();
  return { x: a.x, z: a.z };
}
function placeHands(ax, az, creatorX, creatorZ) {
  const L = WD.hands.L, R = WD.hands.R;
  const cx = creatorX, cz = creatorZ;
  const dx = ax - cx, dz = az - cz, d = Math.hypot(dx, dz) || 1, k = Math.min(1, REACH / d);
  const tx = cx + dx * k, tz = cz + dz * k;
  R.position.lerp(new THREE.Vector3(tx, 1.4, tz), 0.35);
  L.position.lerp(new THREE.Vector3(tx - 1.6, 1.4, tz + 0.4), 0.25);
  L.visible = R.visible = true;
}
function findGrab() {
  const h = handRPos();
  let best = null, bd = GRAB_R;
  for (const [id, o] of WD.others) {
    if (o.big || o.heldBy) continue;
    const d = Math.hypot(o.x - h.x, o.z - h.z);
    if (d < bd) { bd = d; best = id; }
  }
  return best;
}
function toggleGrab() {
  if (!WD.creator) return;
  if (WD.holding) {
    send({ t: 'release', target: WD.holding });
    const o = WD.others.get(WD.holding);
    if (o) { o.heldBy = null; o.y = groundAt(o.x, o.z); }
    WD.holding = null;
    toast('Отпустили');
    return;
  }
  const id = findGrab();
  if (!id) return toast('Никого рядом с правой рукой');
  WD.holding = id;
  const o = WD.others.get(id);
  o.heldBy = WD.me.id;
  toast('Держите ' + o.name);
}
async function buildHere() {
  if (!WD.creator) return;
  const a = aimClamped();
  const x = Math.round(a.x), z = Math.round(a.z);
  if (Math.abs(x) > 40 || Math.abs(z) > 40) return;
  const y = WD.heights.get(cellKey(x, z)) || 0;
  if (y >= 20) return;
  try {
    await val(sb.rpc('world_place_block', { p_x: x, p_y: y, p_z: z, p_color: WD.color }));
    addBlock(x, y, z, WD.color);
    send({ t: 'block', x, y, z, color: WD.color });
  } catch (e) { toast(ru(e)); }
}
async function removeHere() {
  if (!WD.creator) return;
  const a = aimClamped();
  const x = Math.round(a.x), z = Math.round(a.z);
  const h = WD.heights.get(cellKey(x, z));
  if (!h) return;
  const y = h - 1;
  try {
    await val(sb.rpc('world_remove_block', { p_x: x, p_y: y, p_z: z }));
    removeBlock(x, y, z);
    send({ t: 'unblock', x, y, z });
  } catch (e) { toast(ru(e)); }
}
async function resetAll() {
  if (!WD.creator) return;
  if (!confirm('Обнулить мир? Все блоки удалятся, игроки вернутся в центр.')) return;
  try {
    await val(sb.rpc('world_clear'));
    send({ t: 'clear' });
    resetWorld(true);
    toast('Мир обнулён');
  } catch (e) { toast(ru(e)); }
}
/* Сброс у себя. Для всех (кроме инициатора) вызывается по сигналу 'clear'. */
function resetWorld(initiator) {
  clearBlocks();
  if (WD.holding) { const o = WD.others.get(WD.holding); if (o) o.heldBy = null; WD.holding = null; }
  if (WD.heldBy) WD.heldBy = null;
  WD.p.x = (Math.random() - 0.5) * 6; WD.p.z = (Math.random() - 0.5) * 6; WD.p.y = 0;
  if (!initiator) toast('Создатель обнулил мир');
}

/* ---------- Ввод ---------- */
function bindInput() {
  const cv = $q('#w3d');
  const setAim = e => {
    const rc = cv.getBoundingClientRect();
    const nx = ((e.clientX - rc.left) / rc.width) * 2 - 1;
    const ny = -((e.clientY - rc.top) / rc.height) * 2 + 1;
    WD.ray.setFromCamera({ x: nx, y: ny }, WD.cam);
    const hit = new THREE.Vector3();
    if (WD.ray.ray.intersectPlane(WD.plane, hit)) { WD.aim.x = hit.x; WD.aim.z = hit.z; }
  };
  cv.addEventListener('pointermove', e => { if (e.pointerType === 'mouse') setAim(e); else if (WD.joy && WD.joy.id === e.pointerId) updateJoy(e); });
  cv.addEventListener('pointerdown', e => {
    if (e.pointerType === 'touch') {
      if (e.clientX < window.innerWidth * 0.45) { startJoy(e); return; }
      setAim(e);
      return;
    }
    setAim(e);
    if (e.button === 0) toggleGrab();
    if (e.button === 2) (e.shiftKey ? removeHere() : buildHere());
  });
  cv.addEventListener('pointerup', e => { if (WD.joy && WD.joy.id === e.pointerId) endJoy(); });
  cv.addEventListener('pointercancel', () => endJoy());
  cv.addEventListener('contextmenu', e => e.preventDefault());
  window.addEventListener('keydown', e => {
    const k = e.key.toLowerCase();
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', 'w', 'a', 's', 'd'].includes(k)) WD.keys[k] = true;
    if (e.repeat) return;
    if (k === 'e') toggleGrab();
    if (k === 'b') buildHere();
    if (k === 'x') removeHere();
    if (k === 'escape' && WD.holding) toggleGrab();
  });
  window.addEventListener('keyup', e => { WD.keys[e.key.toLowerCase()] = false; });
}
function startJoy(e) {
  WD.joy = { id: e.pointerId, ox: e.clientX, oy: e.clientY, x: 0, y: 0 };
}
function updateJoy(e) {
  const dx = e.clientX - WD.joy.ox, dy = e.clientY - WD.joy.oy;
  const d = Math.hypot(dx, dy) || 1, k = Math.min(1, 50 / d);
  WD.joy.x = dx * k / 50; WD.joy.y = dy * k / 50;
}
function endJoy() { WD.joy = null; }
function moveVector() {
  let mx = 0, mz = 0;
  if (WD.keys.a || WD.keys.arrowleft) mx -= 1;
  if (WD.keys.d || WD.keys.arrowright) mx += 1;
  if (WD.keys.w || WD.keys.arrowup) mz -= 1;
  if (WD.keys.s || WD.keys.arrowdown) mz += 1;
  if (WD.joy) { mx += WD.joy.x; mz += WD.joy.y; }
  const l = Math.hypot(mx, mz);
  if (l > 1) { mx /= l; mz /= l; }
  return { mx, mz };
}

/* ---------- Кадр ---------- */
function frame(now) {
  const dt = Math.min(0.05, (now - WD.last) / 1000 || 0);
  WD.last = now;
  if (WD.me) {
    const v = moveVector();
    moveMe(dt, v.mx, v.mz);
    if (WD.creator) { WD.creatorSeen = Date.now(); }
    /* руки создателя и захват */
    if (WD.creator) {
      const a = aimClamped();
      placeHands(a.x, a.z, WD.p.x, WD.p.z);
      if (WD.holding) {
        const o = WD.others.get(WD.holding);
        if (o) {
          o.x = WD.hands.R.position.x; o.z = WD.hands.R.position.z; o.y = 2.4;
          sendCarry(now, WD.holding);
        } else WD.holding = null;
      }
    }
    if (WD.myGroup) WD.myGroup.position.set(WD.p.x, WD.p.y, WD.p.z);
    sendPos(now);
    /* камера: игрок сзади, создатель — сверху */
    const high = WD.creator;
    const tx = WD.p.x, ty = WD.p.y, tz = WD.p.z;
    const camX = tx, camY = ty + (high ? 26 : 7), camZ = tz + (high ? 22 : 10);
    WD.cam.position.lerp(new THREE.Vector3(camX, camY, camZ), 0.12);
    WD.cam.lookAt(tx, ty + (high ? 2 : 1), tz);
  }
  /* чужие кубики плавно к своим позициям */
  const t = Date.now();
  for (const [id, o] of WD.others) {
    if (t - o.seen > 6000) { WD.scene.remove(o.group); WD.others.delete(id); continue; }
    o.group.position.lerp(new THREE.Vector3(o.x, o.y, o.z), 0.25);
    if (o.role === 'creator') {
      o.group.position.y = o.y;
      if (!WD.creator) placeHands(o.ax, o.az, o.x, o.z);
    }
  }
  if (!WD.creator && t - WD.creatorSeen > 6000) { WD.hands.L.visible = WD.hands.R.visible = false; }
  WD.ren.render(WD.scene, WD.cam);
  WD.raf = requestAnimationFrame(frame);
}

/* ---------- Интерфейс ---------- */
function hudHTML() {
  const online = WD.others.size + 1;
  const absent = Date.now() - WD.creatorSeen > 6000 && !WD.creator;
  const status = WD.creator ? '👑 Вы на карте — великан' : absent ? 'Создателя нет — можно просто бегать' : '👑 Создатель на карте';
  const palette = WD.creator ? `<div class="wh-pal">${PALETTE.map(c => `<button class="wh-sw ${WD.color === c ? 'on' : ''}" data-a="color" data-v="${c}" style="background:${c}" aria-label="Цвет"></button>`).join('')}</div>` : '';
  const acts = WD.creator ? `<div class="wh-acts">
      <button class="wh-btn" data-a="grab">✋ ${WD.holding ? 'Отпустить' : 'Взять'}</button>
      <button class="wh-btn" data-a="build">🧱 Поставить</button>
      <button class="wh-btn" data-a="remove">✖ Убрать</button>
      <button class="wh-btn danger" data-a="reset">🧹 Обнулить</button></div>` : '';
  const hint = WD.creator
    ? 'WASD — ходить · мышь — руки · ЛКМ взять · ПКМ поставить · Shift+ПКМ убрать · E/B/X'
    : 'WASD или джойстик слева — бегать · блоки можно обходить и подниматься по ним';
  return `<div class="wh-top"><div class="wh-status">${status}</div><div class="wh-online">Онлайн: ${online}</div></div>
    ${palette}${acts}<div class="wh-hint">${hint}</div>`;
}
function paintHud() {
  const el = $q('#hud');
  if (el) el.innerHTML = hudHTML();
}
document.addEventListener('click', e => {
  const el = e.target.closest('[data-a]');
  if (!el) return;
  const a = el.dataset.a;
  if (a === 'color') { WD.color = el.dataset.v; paintHud(); return; }
  if (a === 'grab') return toggleGrab();
  if (a === 'build') return buildHere();
  if (a === 'remove') return removeHere();
  if (a === 'reset') return resetAll();
});

/* ---------- Запуск ---------- */
async function init() {
  applyTheme();
  const { data: { session } } = await sb.auth.getSession();
  if (!session) {
    document.body.classList.add('world-gate');
    $q('#app').hidden = false;
    $q('#app').innerHTML = loginGateHTML('world', '3D-мир', 'Войдите в аккаунт Quik, чтобы зайти в мир.');
    return;
  }
  const { data: me } = await sb.from('profiles').select('id,username,display_name,role').eq('id', session.user.id).maybeSingle();
  if (!me) return toast('Профиль не найден');
  WD.me = me;
  WD.creator = me.role === 'creator';
  WD.p.x = (Math.random() - 0.5) * 6; WD.p.z = (Math.random() - 0.5) * 6;
  initScene();
  WD.myGroup = avatar(WD.creator ? 0xff3347 : hashColor(me.id), WD.creator ? CREATOR_SIZE : 1, me.display_name || me.username, me.role);
  WD.creatorGroup = WD.myGroup;
  /* сохранённые блоки */
  const blocks = (await val(sb.rpc('world_list_blocks'))) || [];
  blocks.forEach(b => addBlock(b.x, b.y, b.z, b.color));
  bindInput();
  WD.ch = sb.channel('world-v1', { config: { broadcast: { self: false } } })
    .on('broadcast', { event: 'm' }, ({ payload }) => onMsg(payload))
    .subscribe();
  WD.last = performance.now();
  WD.raf = requestAnimationFrame(frame);
  /* HUD: обновляется раз в полсекунды, без пересоздания сцены */
  setInterval(paintHud, 500);
  paintHud();
}
init().catch(e => toast(ru(e)));
