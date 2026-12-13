/* ============ CONFIG ============ */
const SUPA_URL='https://tdzumkljkyihugzidiui.supabase.co';
const SUPA_KEY='sb_publishable_mRU8lKiQKtC_kGrSO-ILqw_u70pKHo4';
const sb=supabase.createClient(SUPA_URL,SUPA_KEY);
const DOMAIN='quik.app';
const AV=['🙂','😎','🦊','🐱','🐼','🦁','🚀','🔥','🎮','🎧','⚡','🌈','🎨','🌸','👑','🛡️','💜','🌙'];

/* ============ HELPERS ============ */
const $=s=>document.querySelector(s);
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const tm=t=>new Date(t).toLocaleTimeString('ru',{hour:'2-digit',minute:'2-digit'});
const dayL=t=>new Date(t).toLocaleDateString('ru',{day:'numeric',month:'long'});
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const emailOf=u=>u.toLowerCase()+'@'+DOMAIN;
const grad=s=>{const h=[...String(s)].reduce((a,c)=>a+c.charCodeAt(0),0)%360;return`background:linear-gradient(135deg,hsl(${h},75%,58%),hsl(${(h+50)%360},80%,62%))`};
const AVATAR_PREFIX=SUPA_URL+'/storage/v1/object/public/avatars/';
const avEl=(p,cls='')=>{
 const a=String(p.avatar||'');
 const inner=a.startsWith(AVATAR_PREFIX)?`<img src="${esc(a)}" alt="" style="width:100%;height:100%;object-fit:cover">`:esc(a||String(p.username||'?')[0].toUpperCase());
 const av=`<div class="av ${cls}" style="${grad(p.username||p.display_name||'x')};overflow:hidden">${inner}</div>`;
 return p.frame_key?`<span class="avw frm-${esc(p.frame_key)}">${av}</span>`:av;
};
/* Баннер профиля и полоска баннера у друзей (ключ из profiles.banner_key) */
const bannerKey=p=>p&&p.banner_key?`bnr-${esc(p.banner_key)}`:'';
const bannerEl=p=>`<div class="pbanner ${bannerKey(p)}"></div>`;
/* Значки валют: картинки вместо эмодзи */
const COIN_IMG='<img class="cur-ico" src="coin.png" alt="монеты">';
const CRYS_IMG='<img class="cur-ico" src="crystal.png" alt="кристаллы">';
const nameOf=p=>p?(p.display_name||p.username):'';
const roleB=p=>!p?'':p.role==='creator'?'<span class="rb" title="Создатель">🌟</span>':p.role==='main_owner'?'<span class="rb" title="Главный Овнер">💎</span>':p.role==='owner'?'<span class="rb" title="Владелец">👑</span>':p.role==='admin'?'<span class="rb" title="Администратор">🛡️</span>':p.role==='moderator'?'<span class="rb" title="Модератор">🎧</span>':'';
const RN={user:'пользователь',moderator:'модератор',admin:'администратор',owner:'владелец',main_owner:'Главный Овнер',creator:'Создатель'};
/* Владелец Quik или Главный Овнер: все права владельца */
const isTopRole=r=>r==='owner'||r==='main_owner'||r==='creator';
const MARK=id=>`<svg viewBox="0 0 120 120"><defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8f7bff"/><stop offset="1" stop-color="#ff5fa2"/></linearGradient></defs><rect width="120" height="120" rx="34" fill="url(#${id})"/><path transform="translate(18.55 90.60) scale(0.10337 -0.10337)" d="M562 -120 472 1Q432 -7 394 -7Q295 -7 212.5 39.0Q130 85 81.5 167.5Q33 250 33 353Q33 456 81.5 538.0Q130 620 212.5 666.0Q295 712 394 712Q493 712 575.5 666.0Q658 620 705.5 538.0Q753 456 753 353Q753 263 716.5 188.5Q680 114 615 65L769 -120ZM394 149Q478 149 528.5 205.0Q579 261 579 353Q579 446 528.5 501.5Q478 557 394 557Q309 557 258.5 502.0Q208 447 208 353Q208 260 258.5 204.5Q309 149 394 149Z" fill="#fff"/></svg>`;
const val=async p=>{const{data,error}=await p;if(error)throw error;return data};
function ru(e){const m=String(e?.message||e||'');
 if(/Invalid login/i.test(m))return'Неверный логин или пароль';
 if(/already registered|User already/i.test(m))return'Такой логин уже занят';
 if(/duplicate key|unique/i.test(m))return'Такой логин или заявка уже существует';
 if(/Database error/i.test(m))return'Ошибка базы при создании профиля (см. SQL-починку)';
 if(/least 6|at least 6/i.test(m))return'Пароль минимум 6 символов';
 if(/CONFIRM_EMAIL/.test(m))return'Отключи «Confirm email» в Supabase (см. инструкцию)';
 if(/row-level security|permission|policy/i.test(m))return'Нет прав на это действие';
 if(/fetch|network|Failed/i.test(m))return'Нет связи с сервером';
 return m||'Что-то пошло не так'}
function toast(m){const d=document.createElement('div');d.className='toast';d.textContent=m;document.body.appendChild(d);setTimeout(()=>d.classList.add('out'),2200);setTimeout(()=>d.remove(),2700)}
const getTheme=()=>localStorage.quik_th||'dark';
function applyTheme(){document.documentElement.dataset.t=getTheme()}


/* ============ НАГРУЗКА ============ */
/* Склеивает частые события realtime в один запрос к базе (экономит Supabase) */
const debounce=(f,ms=300)=>{let t;return(...a)=>{clearTimeout(t);t=setTimeout(()=>f(...a),ms)}};
/* Базовый адрес сайта (работает и в корне Netlify, и в подпапке GitHub Pages) */
const siteBase=()=>location.origin+location.pathname.replace(/\/[^/]*$/,'/');

/* ============ ИКОНКИ ПРИЛОЖЕНИЙ ============ */
/* У каждого приложения свой цвет и свой символ. Используются в меню, в шапках и в списке «Приложения». */
const QAPPS = {
  world:   { name: '3D-мир',          d: 'Бегайте по карте вместе', c: ['#2ec4b6', '#5b8cff'], href: 'world.html', g: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9L12 3z" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9" stroke="#fff" stroke-width="2"/>' },
  shop:    { name: 'Магазин призов',  d: 'Подарки и NFT за монеты', c: ['#ff8a3d', '#ffc04d'], href: 'shop.html', g: '<path d="M5 9h14l-1.2 9.2a2 2 0 01-2 1.8H8.2a2 2 0 01-2-1.8L5 9z" fill="#fff"/><path d="M8.5 9V7.5a3.5 3.5 0 017 0V9" fill="none" stroke="#fff" stroke-width="2"/>' },
  manage:  { name: 'Управление',        d: 'Игры, магазин и подарки', c: ['#5b8cff', '#8f7bff'], href: 'manage.html', g: '<path d="M12 8.5a3.5 3.5 0 100 7 3.5 3.5 0 000-7z" fill="#fff"/><path d="M4 12h2.2M17.8 12H20M12 4v2.2M12 17.8V20M6.3 6.3l1.6 1.6M16.1 16.1l1.6 1.6M6.3 17.7l1.6-1.6M16.1 7.9l1.6-1.6" stroke="#fff" stroke-width="2" stroke-linecap="round"/>' },
  chat:    { name: 'Чаты',             d: 'Друзья, каналы и сообщения', c: ['#8f7bff', '#ff5fa2'], href: 'index.html',      g: '<path d="M4 6a2 2 0 012-2h12a2 2 0 012 2v8a2 2 0 01-2 2h-7l-4 3v-3H6a2 2 0 01-2-2V6z" fill="#fff"/>' },
  events:  { name: 'События',          d: 'Записи на мероприятия',     c: ['#ff8a3d', '#ffc04d'], href: 'events.html',      g: '<rect x="4" y="5" width="16" height="15" rx="3" fill="none" stroke="#fff" stroke-width="2"/><path d="M4 10h16M9 3v4M15 3v4" stroke="#fff" stroke-width="2" stroke-linecap="round"/>' },
  dino:    { name: 'Динозаврик',       d: 'Раннер и лидерборд',        c: ['#2fbf71', '#7ae0a1'], href: 'dino.html',        g: '<path d="M5 13c0-4 3-7 7-7h3l2-2v4c1 1 1 3 0 4l-1 6h-2l-1-4h-3l-1 4H7l1-5c-2 0-3-.5-3-1z" fill="#fff"/><circle cx="15.5" cy="9.5" r="1" fill="#2fbf71"/>' },
  market:  { name: 'Маркетплейс',      d: 'Покупки и продажи',         c: ['#ff5fa2', '#ff9ccc'], href: 'marketplace.html', g: '<path d="M5 8h14l-1 12H6L5 8z" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round"/><path d="M9 8V6a3 3 0 016 0v2" fill="none" stroke="#fff" stroke-width="2"/>' },
  invite:  { name: 'Quik Invite',      d: 'Приглашения с тортом',      c: ['#e0566b', '#f7a1b0'], href: 'invite.html',      g: '<rect x="5" y="12" width="14" height="7" rx="1.5" fill="none" stroke="#fff" stroke-width="2"/><path d="M5 15.5h14" stroke="#fff" stroke-width="2"/><path d="M12 5v4" stroke="#fff" stroke-width="2" stroke-linecap="round"/>' },
  auth:    { name: 'Authenticator',    d: 'Выдача заказов курьером',   c: ['#3aa0ff', '#8fd0ff'], href: 'authenticator.html', g: '<path d="M12 3l7 3v5c0 4.5-3 8-7 9-4-1-7-4.5-7-9V6l7-3z" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round"/><path d="M9 12l2 2 4-4" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"/>' },
  tokens:  { name: 'API-токены',       d: 'Доступ к данным из кода',   c: ['#8a8fa3', '#c9cde0'], href: 'tokens.html',      g: '<circle cx="8" cy="12" r="3.5" fill="none" stroke="#fff" stroke-width="2"/><path d="M11.5 12H20M17 12v3M20 12v2" stroke="#fff" stroke-width="2" stroke-linecap="round"/>' },
  support: { name: 'Поддержка',        d: 'Обращения к команде',       c: ['#20b2aa', '#7fe3dc'], href: 'support.html',     g: '<path d="M5 14v-2a7 7 0 0114 0v2" fill="none" stroke="#fff" stroke-width="2"/><rect x="4" y="13" width="4" height="6" rx="1.5" fill="#fff"/><rect x="16" y="13" width="4" height="6" rx="1.5" fill="#fff"/>' },
  quikid:  { name: 'Войти через Quik', d: 'Подключить свой сайт',      c: ['#7b61ff', '#ff5fa2'], href: 'apps.html',        g: '<circle cx="11" cy="11" r="6" fill="none" stroke="#fff" stroke-width="2.6"/><path d="M15.5 15.5L20 20" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/>' },
  calendar:{ name: 'Новогодний календарь', d: 'Адвент и задания',   c: ['#e0313b', '#1fa15a'], href: 'calendar.html',   g: '<rect x="4" y="8" width="16" height="12" rx="2" fill="none" stroke="#fff" stroke-width="2"/><path d="M4 12h16M12 8v12" stroke="#fff" stroke-width="2"/><path d="M12 8c-2-3-6-3-6-1s4 1 6 1zm0 0c2-3 6-3 6-1s-4-1-6-1z" fill="none" stroke="#fff" stroke-width="2"/>' },
  games:   { name: 'Игры', d: 'Динозаврик и Новогодняя', c: ['#2fbf71', '#e0313b'], href: 'games.html', g: '<rect x="3" y="8" width="18" height="10" rx="5" fill="none" stroke="#fff" stroke-width="2"/><path d="M8 13h4M10 11v4" stroke="#fff" stroke-width="2"/><circle cx="16" cy="12" r="1" fill="#fff"/><circle cx="18" cy="14" r="1" fill="#fff"/>' },
  inventory:{ name: 'Инвентарь', d: 'Подарки и NFT', c: ['#c9a227', '#ffc83d'], href: 'inventory.html', g: '<rect x="5" y="8" width="14" height="12" rx="2" fill="none" stroke="#fff" stroke-width="2"/><path d="M9 8V6a3 3 0 016 0v2" fill="none" stroke="#fff" stroke-width="2"/>' },
  creator: { name: 'Создатель', d: 'Роли, разрешения и NFT', c: ['#f5b82e', '#ffe08a'], href: 'creator.html', g: '<path d="M12 3l2.6 5.6 6 .8-4.4 4.2 1.1 6-5.3-3-5.3 3 1.1-6L3.4 9.4l6-.8z" fill="#fff"/>' },
  panel:   { name: 'Панель',           d: 'Администрация Quik',        c: ['#f5b82e', '#ffe08a'], href: 'owner.html',       g: '<path d="M4 17L3 8l5 4 4-6 4 6 5-4-1 9H4z" fill="#fff"/>' },
};
/* Иконка приложения: цветной квадрат со своим символом */
function qIcon(key, size = 40) {
  const a = QAPPS[key] || QAPPS.quikid;
  return `<span class="qa-ic" style="--s:${size}px;background:linear-gradient(135deg,${a.c[0]},${a.c[1]})" aria-hidden="true"><svg viewBox="0 0 24 24">${a.g}</svg></span>`;
}
/* Заголовок приложения: иконка + название */
const qBrand = key => `<span class="qb-ic">${qIcon(key, 28)}</span>`;
/* Знак Quik для кнопки входа */
const QMARK = `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="6" fill="none" stroke="#fff" stroke-width="2.6"/><path d="M15.5 15.5L20 20" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/></svg>`;

/* ============ ВХОД В ПРИЛОЖЕНИЯ ============ */
/* Названия экранов входа для страниц, которых нет в QAPPS */
const QLOGIN_NAME = { chat: 'Чаты', space: 'Мессенджер', home: 'Quik', ny: 'Новогодняя игра', games: 'Игры' };
const appName = k => (QAPPS[k] && QAPPS[k].name) || QLOGIN_NAME[k] || 'Quik';
/* Текущая страница: после входа вернёмся сюда */
const here = () => location.href.split('#')[0];
/* «Войти через Quik»: экран Quik, после подтверждения возврат на эту же страницу */
const quikLoginHref = (key, back = here()) => 'connect.html?app=' + encodeURIComponent(key) + '&r=' + encodeURIComponent(back);
/* «Логин и пароль»: форма входа на главной, потом вернёт на эту страницу */
const passLoginHref = () => {
  const page = (location.pathname.split('/').pop() || 'index.html') + location.search;
  return 'index.html?next=' + encodeURIComponent(page);
};
/* Две кнопки входа (withPass=false — только Quik) */
function loginOptionsHTML(key, withPass = true) {
  return `<div class="qlogin">
    <a class="qbtn lg" href="${quikLoginHref(key)}"><span class="qbtn-mark">${QMARK}</span>Войти через Quik</a>
    ${withPass ? `<a class="qlogin-p" href="${passLoginHref()}">Войти логином и паролем</a>` : ''}
  </div>`;
}
/* Экран входа на всю страницу (для приложений без своей верстки) */
function loginGateHTML(key, title, text) {
  return `<div class="authwrap"><div class="card2 qcons">
    <div class="qcons-top">
      <div class="qcons-logo"><span class="qbtn-mark" style="width:44px;height:44px">${QMARK}</span></div>
      <div class="qcons-title">${esc(title)}</div>
    </div>
    <p class="sub2" style="margin:10px 0 16px">${esc(text)}</p>
    ${loginOptionsHTML(key)}
  </div></div>`;
}



/* ============ НОВОГОДНЯЯ ТЕМА (одна на всех, меняет Главный Овнер) ============ */
/* Классическая тема остаётся как была. Новогодняя подключает christmas-theme.css, картинки и календарь. */
const XMAS_ICON_192 = 'christmas-icon-192.png';
const XMAS_ICON_512 = 'christmas-icon-512.png';
window.__appTheme = window.__appTheme || 'classic';

async function swapManifest(on) {
  const link = document.querySelector('link[rel=manifest]');
  if (!link) return;
  if (!link.dataset.orig) link.dataset.orig = link.getAttribute('href');
  if (!on) { link.href = link.dataset.orig; return; }
  try {
    const base = new URL('.', location.href).href;
    const j = await (await fetch(link.dataset.orig)).json();
    j.start_url = base;
    j.scope = base;
    j.icons = [
      { src: new URL(XMAS_ICON_192, base).href, sizes: '192x192', type: 'image/png' },
      { src: new URL(XMAS_ICON_512, base).href, sizes: '512x512', type: 'image/png' },
    ];
    link.href = URL.createObjectURL(new Blob([JSON.stringify(j)], { type: 'application/manifest+json' }));
  } catch (e) {}
}

function applyAppTheme(name) {
  const on = name === 'christmas';
  try { localStorage.quik_app_theme = on ? 'christmas' : 'classic'; } catch (e) {}
  const changed = window.__appTheme !== (on ? 'christmas' : 'classic');
  window.__appTheme = on ? 'christmas' : 'classic';
  document.documentElement.dataset.xmas = on ? '1' : '0';

  let css = document.getElementById('christmas-theme-link');
  if (on && !css) {
    css = document.createElement('link');
    css.id = 'christmas-theme-link'; css.rel = 'stylesheet'; css.href = 'christmas-theme.css';
    document.head.appendChild(css);
  } else if (!on && css) css.remove();

  const mark = document.querySelector('#splash .mark');
  if (mark) {
    let img = mark.querySelector('.xmas-img');
    if (on && !img) {
      img = document.createElement('img');
      img.className = 'xmas-img'; img.alt = ''; img.src = XMAS_ICON_512;
      mark.appendChild(img);
    } else if (!on && img) img.remove();
  }

  const icon = document.querySelector('link[rel=icon]');
  if (icon) {
    icon.href = on ? XMAS_ICON_192 : 'icon.svg';
    icon.type = on ? 'image/png' : 'image/svg+xml';
  }
  swapManifest(on);
  if (changed) window.dispatchEvent(new CustomEvent('quik-theme', { detail: window.__appTheme }));
}

function initAppTheme() {
  /* Сразу берём последнюю известную тему, чтобы не было мигания, потом сверяем с базой */
  applyAppTheme(localStorage.quik_app_theme === 'christmas' ? 'christmas' : 'classic');
  sb.rpc('get_app_theme').then(({ data }) => {
    if (data) applyAppTheme(data === 'christmas' ? 'christmas' : 'classic');
  }).catch(() => {});
  /* Смена темы главным овнером приходит всем открытым вкладкам сразу */
  sb.channel('app-theme')
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'app_settings', filter: 'key=eq.app_theme' },
      p => applyAppTheme(p.new && p.new.value === 'christmas' ? 'christmas' : 'classic'))
    .subscribe();
}
if (document.body) initAppTheme();
else document.addEventListener('DOMContentLoaded', initAppTheme);


/* ============ NFT и подарки: картинки, открытие с анимацией, карточки в чате ============ */
const NFT_IMG = { gift: 'christmas-gift.png', boy: 'christmas-boy.png', dino: 'christmas-dino.svg' };
const NFT_TITLE = { gift: 'Новогодний подарок', boy: 'Мальчик Q', dino: 'Динозаврик',
  frame_ice: 'Ледяная рамка', frame_aurora: 'Рамка «Северное сияние»', frame_galaxy: 'Рамка «Галактика»', frame_crown: 'Рамка «Корона»',
  banner_sunset: 'Баннер «Закат»', banner_neon: 'Баннер «Неон»', banner_ice: 'Баннер «Лёд»', banner_galaxy: 'Баннер «Галактика»',
  creator: 'CreatorNFT' };
const NFT_KIND = { frame_ice: 'frame', frame_aurora: 'frame', frame_galaxy: 'frame', frame_crown: 'frame',
  banner_sunset: 'banner', banner_neon: 'banner', banner_ice: 'banner', banner_galaxy: 'banner', creator: 'creator' };
/* Превью NFT: картинка, если есть; у рамок и баннеров — живое оформление */
function nftArt(key, cls=''){
  if(NFT_IMG[key])return `<img class="${cls}" src="${esc(NFT_IMG[key])}" alt="" onerror="this.replaceWith(Object.assign(document.createElement('div'),{className:'${cls} nft-noimg',textContent:'💎'}))">`;
  if(NFT_KIND[key]==='banner')return `<div class="${cls} nft-prev-banner bnr-${esc(key)}"></div>`;
  if(NFT_KIND[key]==='frame'||NFT_KIND[key]==='creator')return `<div class="${cls} nft-prev-frame"><span class="avw frm-${esc(key)}"><span class="av" style="background:#262548">★</span></span></div>`;
  return `<div class="${cls} nft-noimg">💎</div>`;
}
/* Каталог NFT из базы: название, тип и ссылка на картинку. Вызывается перед показом NFT. */
async function loadNftCatalog(){
  const rows=await val(sb.from('nft_items').select('key,title,kind,image_url'));
  (rows||[]).forEach(r=>{
    NFT_TITLE[r.key]=r.title;
    NFT_KIND[r.key]=r.kind;
    if(r.image_url)NFT_IMG[r.key]=r.image_url;else delete NFT_IMG[r.key];
  });
}

/* Открытие: коробка трясётся, лопается, летят искры, появляется результат.
   coins — если NFT не выпал. */
function nftReveal(key, serial, coins) {
  const d = document.createElement('div');
  d.className = 'rv gfx';
  const won = key
    ? `<img class="gfx-nft" src="${esc(NFT_IMG[key] || '')}" alt="">
       <h2>Вам выпал NFT!</h2><p>${esc(NFT_TITLE[key] || 'NFT')} · #${serial}</p>`
    : `<h2>Подарок открыт</h2><p>${coins ? '+' + coins + ' монет' : 'В этот раз без NFT'}</p>`;
  d.innerHTML = `<div class="gfx-stage">
      <img class="gfx-box" src="christmas-gift.png" alt="">
      <div class="gfx-result" hidden><div class="gfx-card">${won}<button class="btn" data-close="1">Супер</button></div></div>
    </div>`;
  document.body.appendChild(d);
  const box = d.querySelector('.gfx-box');
  const res = d.querySelector('.gfx-result');
  const stage = d.querySelector('.gfx-stage');
  const timers = [
    setTimeout(() => { box.classList.add('gfx-open'); gfxBurst(stage); }, 1400),
    setTimeout(() => { res.hidden = false; res.classList.add('gfx-in'); }, 1950),
  ];
  const close = () => { timers.forEach(clearTimeout); d.remove(); };
  d.addEventListener('click', ev => {
    if (ev.target === d || (ev.target.dataset && ev.target.dataset.close)) close();
  });
}
function gfxBurst(stage) {
  const cols = ['#e0313b', '#1fa15a', '#ffc83d', '#ffffff'];
  for (let i = 0; i < 46; i++) {
    const c = document.createElement('i');
    c.className = 'cf';
    const a = Math.random() * Math.PI * 2;
    const r = 90 + Math.random() * 160;
    c.style.setProperty('--x', Math.cos(a) * r + 'px');
    c.style.setProperty('--y', Math.sin(a) * r + 'px');
    c.style.setProperty('--r', (Math.random() * 720 - 360) + 'deg');
    c.style.setProperty('--c', cols[i % cols.length]);
    c.style.animationDelay = (Math.random() * 0.12) + 's';
    stage.appendChild(c);
  }
}

/* Сообщение-подарок в чате. Тело сообщения строит сервер: [[gift|id|ключ|шанс]] или [[nft|ключ|номер|id]] */
function msgBody(body, mine) {
  const s = String(body == null ? '' : body);
  const m = s.match(/^\[\[(gift|nft)\|([^\]]*)\]\]$/);
  if (!m) return esc(s);
  const p = m[2].split('|');
  const btn = mine ? '' : '<a class="gcard-b" href="inventory.html">Открыть в инвентаре</a>';
  if (m[1] === 'nft') {
    const key = p[0], serial = p[1];
    return `<div class="gcard"><img src="${esc(NFT_IMG[key] || '')}" alt=""><div><b>💎 NFT «${esc(NFT_TITLE[key] || key)}»</b><small>#${esc(serial)}</small></div></div>${btn}`;
  }
  const key = p[1], chance = p[2];
  return `<div class="gcard"><img src="${esc(NFT_IMG[key] || 'christmas-gift.png')}" alt=""><div><b>🎁 Подарок</b><small>Шанс на NFT «${esc(NFT_TITLE[key] || key)}»: ${esc(chance)}%</small></div></div>${btn}`;
}

/* ============ ЛИДЕРБОРДЫ (общие для всех игр) ============
   Создатель в рейтинге отмечается красной рамкой и подписью «вне игры». */
async function withRoles(rows, key) {
  const names = [...new Set((rows || []).map(r => r[key]).filter(Boolean))];
  if (!names.length) return rows || [];
  const pr = (await val(sb.from('profiles').select('username,role').in('username', names))) || [];
  const roles = {};
  pr.forEach(p => { roles[p.username] = p.role; });
  rows.forEach(r => { r.is_creator = roles[r[key]] === 'creator'; });
  return rows;
}
const lbClass = r => [r.is_creator ? 'is-creator' : '', r.me ? 'me' : ''].filter(Boolean).join(' ');
const lbTag = r => r.is_creator ? '<small class="out-tag">вне игры</small>' : '';
