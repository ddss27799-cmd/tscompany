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
