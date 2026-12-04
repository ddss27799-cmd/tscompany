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
 return`<div class="av ${cls}" style="${grad(p.username||p.display_name||'x')};overflow:hidden">${inner}</div>`;
};
const nameOf=p=>p?(p.display_name||p.username):'';
const roleB=p=>!p?'':p.role==='owner'?'<span class="rb" title="Владелец">👑</span>':p.role==='admin'?'<span class="rb" title="Администратор">🛡️</span>':p.role==='moderator'?'<span class="rb" title="Модератор">🎧</span>':'';
const RN={user:'пользователь',moderator:'модератор',admin:'администратор',owner:'владелец'};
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
  chat:    { name: 'Чаты',             d: 'Друзья, каналы и сообщения', c: ['#8f7bff', '#ff5fa2'], href: 'index.html',      g: '<path d="M4 6a2 2 0 012-2h12a2 2 0 012 2v8a2 2 0 01-2 2h-7l-4 3v-3H6a2 2 0 01-2-2V6z" fill="#fff"/>' },
  events:  { name: 'События',          d: 'Записи на мероприятия',     c: ['#ff8a3d', '#ffc04d'], href: 'events.html',      g: '<rect x="4" y="5" width="16" height="15" rx="3" fill="none" stroke="#fff" stroke-width="2"/><path d="M4 10h16M9 3v4M15 3v4" stroke="#fff" stroke-width="2" stroke-linecap="round"/>' },
  dino:    { name: 'Динозаврик',       d: 'Раннер и лидерборд',        c: ['#2fbf71', '#7ae0a1'], href: 'dino.html',        g: '<path d="M5 13c0-4 3-7 7-7h3l2-2v4c1 1 1 3 0 4l-1 6h-2l-1-4h-3l-1 4H7l1-5c-2 0-3-.5-3-1z" fill="#fff"/><circle cx="15.5" cy="9.5" r="1" fill="#2fbf71"/>' },
  market:  { name: 'Маркетплейс',      d: 'Покупки и продажи',         c: ['#ff5fa2', '#ff9ccc'], href: 'marketplace.html', g: '<path d="M5 8h14l-1 12H6L5 8z" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round"/><path d="M9 8V6a3 3 0 016 0v2" fill="none" stroke="#fff" stroke-width="2"/>' },
  invite:  { name: 'Quik Invite',      d: 'Приглашения с тортом',      c: ['#e0566b', '#f7a1b0'], href: 'invite.html',      g: '<rect x="5" y="12" width="14" height="7" rx="1.5" fill="none" stroke="#fff" stroke-width="2"/><path d="M5 15.5h14" stroke="#fff" stroke-width="2"/><path d="M12 5v4" stroke="#fff" stroke-width="2" stroke-linecap="round"/>' },
  auth:    { name: 'Authenticator',    d: 'Выдача заказов курьером',   c: ['#3aa0ff', '#8fd0ff'], href: 'authenticator.html', g: '<path d="M12 3l7 3v5c0 4.5-3 8-7 9-4-1-7-4.5-7-9V6l7-3z" fill="none" stroke="#fff" stroke-width="2" stroke-linejoin="round"/><path d="M9 12l2 2 4-4" fill="none" stroke="#fff" stroke-width="2" stroke-linecap="round"/>' },
  tokens:  { name: 'API-токены',       d: 'Доступ к данным из кода',   c: ['#8a8fa3', '#c9cde0'], href: 'tokens.html',      g: '<circle cx="8" cy="12" r="3.5" fill="none" stroke="#fff" stroke-width="2"/><path d="M11.5 12H20M17 12v3M20 12v2" stroke="#fff" stroke-width="2" stroke-linecap="round"/>' },
  support: { name: 'Поддержка',        d: 'Обращения к команде',       c: ['#20b2aa', '#7fe3dc'], href: 'support.html',     g: '<path d="M5 14v-2a7 7 0 0114 0v2" fill="none" stroke="#fff" stroke-width="2"/><rect x="4" y="13" width="4" height="6" rx="1.5" fill="#fff"/><rect x="16" y="13" width="4" height="6" rx="1.5" fill="#fff"/>' },
  quikid:  { name: 'Войти через Quik', d: 'Подключить свой сайт',      c: ['#7b61ff', '#ff5fa2'], href: 'apps.html',        g: '<circle cx="11" cy="11" r="6" fill="none" stroke="#fff" stroke-width="2.6"/><path d="M15.5 15.5L20 20" stroke="#fff" stroke-width="2.6" stroke-linecap="round"/>' },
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
const QLOGIN_NAME = { chat: 'Чаты', space: 'Мессенджер', home: 'Quik' };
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

