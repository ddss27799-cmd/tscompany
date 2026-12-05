/* Панель владельца и администрации: роли, баны, журнал, подарочные коды, мессенджеры */
const ROLES=['user','moderator','admin','owner'];
let THEME='classic';
const O={me:null,users:[],log:[],gifts:[],spaces:[],q:''};

async function loadGifts(){
  O.gifts=(await val(sb.from('gift_codes').select('code,reward,max_uses,uses,expires_at').order('created_at',{ascending:false}).limit(30)))||[];
}
async function loadSpaces(){
  O.spaces=(await val(sb.from('spaces').select('id,name,slug,owner:profiles!owner_id(username)').order('created_at',{ascending:false})))||[];
}
function giftsHTML(){
  const rows=O.gifts.map(g=>`<div class="log"><b style="letter-spacing:1px;color:var(--tx)">${esc(g.code)}</b> · +${g.reward} монет · активаций ${g.uses}/${g.max_uses}${g.expires_at?' · до '+dayL(g.expires_at):''}</div>`).join('');
  return`<div class="adm-row" style="gap:8px">
    <input id="gr" class="field-i" type="number" min="1" placeholder="Монет" style="margin:0;width:110px">
    <input id="gm" class="field-i" type="number" min="1" value="1" placeholder="Активаций" style="margin:0;width:120px">
    <input id="gd" class="field-i" type="number" min="1" placeholder="Дней (необяз.)" style="margin:0;width:150px">
    <button class="sm-b" data-a="mkgift">Создать код</button></div>
    <div id="glist">${rows||'<div class="hint">Кодов пока нет</div>'}</div>`;
}
function spacesHTML(){
  const base=location.origin;
  const rows=O.spaces.map(s=>{
    const url=`${siteBase()}space.html?s=${encodeURIComponent(s.slug)}`;
    return `<div class="adm-row"><div class="meta"><div class="nm">${esc(s.name)}</div><div class="sub">${esc(s.slug)}.quick · владелец @${esc(s.owner?.username||'?')}</div><div class="sub" style="word-break:break-all">${esc(url)}</div></div><button class="sm-g" data-a="copysp" data-v="${esc(url)}">Копировать</button><button class="sm-g" data-a="delsp" data-id="${s.id}" style="color:#ff6b8a">🗑</button></div>`;
  }).join('');
  return `<div class="adm-row" style="gap:8px">
    <input id="sn" class="field-i" maxlength="40" placeholder="Название" style="margin:0;flex:1;min-width:150px">
    <input id="ss" class="field-i" maxlength="30" placeholder="адрес латиницей" style="margin:0;width:170px">
    <button class="sm-b" data-a="mkspace">Создать</button></div>
    <p class="hint" style="text-align:left;padding:4px 0 8px">Владельцем мессенджера становится ваш аккаунт. Вы добавляете участников и ставите картинку. Вход только через Quik.</p>
    ${rows||'<div class="hint">Мессенджеров пока нет</div>'}`;
}

async function loadUsers(){
  let q=sb.from('profiles').select('id,username,display_name,avatar,role,banned').order('username').limit(50);
  const s=O.q.trim().replace(/[^a-zA-Z0-9_]/g,'');
  if(s)q=q.ilike('username',`%${s}%`);
  O.users=(await val(q))||[];
}
async function loadLog(){
  O.log=(await val(sb.from('audit_log').select('action,value,created_at,actor:profiles!actor_id(username),target:profiles!target_id(username)').order('created_at',{ascending:false}).limit(50)))||[];
}
function usersHTML(){
  if(!O.users.length)return'<div class="hint">Никого не нашли</div>';
  const isOwner=isTopRole(O.me.role);
  return O.users.map(p=>{
    const isMe=p.id===O.me.id;
    const canBan=!isMe&&(isOwner||!['owner','main_owner','creator','admin'].includes(p.role));
    const roleCtl=isOwner&&!isMe&&!['main_owner','creator'].includes(p.role)
      ?`<select class="field-i" data-a="role" data-id="${p.id}" style="width:auto;margin:0;padding:8px 10px">${ROLES.map(r=>`<option value="${r}" ${p.role===r?'selected':''}>${RN[r]}</option>`).join('')}</select>`
      :`<span class="sub">${RN[p.role]||p.role}</span>`;
    const ban=canBan?(p.banned
      ?`<button class="sm-g" data-a="unban" data-id="${p.id}">Разбан</button>`
      :`<button class="sm-g" data-a="ban" data-id="${p.id}" style="color:#ff6b8a">🚫 Бан</button>`):'';
    return`<div class="adm-row">${avEl(p,'sm')}<div class="meta"><div class="nm">${esc(p.display_name||p.username)} ${roleB(p)}${p.banned?' 🚫':''}</div><div class="sub">@${esc(p.username)}</div></div>${roleCtl}${ban}</div>`;
  }).join('');
}
function logHTML(){
  if(!O.log.length)return'<div class="hint">Действий пока нет</div>';
  return O.log.map(l=>{
    const what=l.action==='theme'?`тема → ${l.value==='christmas'?'новогодняя':'классическая'}`:l.action==='role'?`роль → ${esc(RN[l.value]||l.value)}`:(l.value==='true'?'бан':'разбан');
    return`<div class="log">${dayL(l.created_at)} ${tm(l.created_at)} · @${esc(l.actor?.username||'система')} → @${esc(l.target?.username||'?')}: ${what}</div>`;
  }).join('');
}
function paint(){
  const isOwner=isTopRole(O.me.role);
  $('#app').innerHTML=`<div class="page-wrap"><header class="topbar"><a class="ib" href="index.html" title="В чаты">‹</a><div class="brand">${qBrand('panel')}Панель</div><div class="sp"></div><span class="sub">${RN[O.me.role]}</span></header>
  <div class="page">
    <div class="sec" style="padding-left:0">Пользователи</div>
    <input class="search" placeholder="Поиск по логину" value="${esc(O.q)}" data-in="uq">
    <div id="ulist" style="margin-top:8px">${usersHTML()}</div>
    ${O.me.role==='main_owner'?`<div class="sec" style="padding-left:0">Оформление</div>${themeHTML()}`:''}
    ${isOwner?`<div class="sec" style="padding-left:0">Новогодние подарки</div>${giftFormHTML()}<div class="sec" style="padding-left:0">Мессенджеры</div>${spacesHTML()}
      <div class="sec" style="padding-left:0">Подарочные коды</div>${giftsHTML()}
      <div class="sec" style="padding-left:0">Журнал действий</div><div id="llist">${logHTML()}</div>`:''}
  </div></div>`;
}
async function refresh(){
  await loadUsers();
  if(isTopRole(O.me.role))await loadLog();
  const u=$('#ulist');if(u)u.innerHTML=usersHTML();
  const l=$('#llist');if(l)l.innerHTML=logHTML();
}
async function refreshSpaces(){await loadSpaces();paint()}

document.addEventListener('click',async e=>{
  const el=e.target.closest('[data-a]');if(!el||el.tagName==='SELECT')return;
  const a=el.dataset.a,id=el.dataset.id;
  try{
    if(a==='mkgift'){
      const reward=parseInt($('#gr').value,10);
      const max=parseInt($('#gm').value||'1',10);
      const days=parseInt($('#gd').value||'',10)||null;
      if(!(reward>0))return toast('Укажите количество монет');
      const{data,error}=await sb.rpc('create_gift_code',{p_reward:reward,p_max_uses:max,p_days:days});
      if(error)throw error;
      toast('Код создан: '+data);
      await loadGifts();paint();
      return;
    }
    if(a==='mkspace'){
      const name=($('#sn').value||'').trim(),slug=($('#ss').value||'').trim().toLowerCase();
      if(name.length<2)return toast('Название — минимум 2 символа');
      const{error}=await sb.rpc('create_space',{p_name:name,p_slug:slug});
      if(error)throw error;
      toast('Мессенджер создан: '+slug+'.quick');
      return refreshSpaces();
    }
    if(a==='delsp'){
      if(!confirm('Удалить мессенджер вместе с перепиской? Это необратимо.'))return;
      const{error}=await sb.rpc('delete_space',{p_space:id});
      if(error)throw error;
      toast('Мессенджер удалён');
      return refreshSpaces();
    }
    if(a==='copysp'){
      try{await navigator.clipboard.writeText(el.dataset.v);toast('Ссылка скопирована')}
      catch(err){toast(el.dataset.v)}
      return;
    }
    if(a==='sendgift'){
      const u=($('#gu').value||'').trim();
      const c=parseInt($('#gc').value,10);
      const nft=$('#gn').value;
      const chance=parseFloat(String($('#gch').value).replace(',','.'))/100;
      const coins=parseInt($('#gco').value||'0',10);
      if(!(c>=1&&c<=10))return toast('Коробок от 1 до 10');
      if(!(chance>=0&&chance<=1))return toast('Шанс от 0 до 100%');
      if(!(coins>=0&&coins<=1000))return toast('Монет от 0 до 1000');
      if(!confirm(`Отправить ${c} шт. ${u?'@'+u:'всем пользователям'}? Шанс на NFT ${(chance*100).toFixed(2)}%`))return;
      const{data,error}=await sb.rpc('owner_send_gift',{p_username:u||null,p_count:c,p_nft:nft,p_chance:chance,p_coins:coins});
      if(error)throw error;
      toast(`Отправлено подарков: ${data}`);
      return;
    }
    if(a==='theme'){
      const next=el.dataset.v;
      if(!confirm(next==='christmas'?'Включить новогоднюю тему для всех пользователей?':'Вернуть классическую тему для всех?'))return;
      const{error}=await sb.rpc('set_app_theme',{p_theme:next});
      if(error)throw error;
      THEME=next;toast('Тема обновлена у всех');
      return paint();
    }
    if(a!=='ban'&&a!=='unban')return;
    const{error}=await sb.from('profiles').update({banned:a==='ban'}).eq('id',id);
    if(error)throw error;
    toast(a==='ban'?'Пользователь заблокирован':'Пользователь разблокирован');
    await refresh();
  }catch(err){toast(ru(err))}
});
document.addEventListener('change',async e=>{
  const el=e.target;if(el.dataset.a!=='role')return;
  const role=el.value;
  if(el.dataset.id===O.me.id){toast('Нельзя менять свою роль');return refresh()}
  if(!confirm(`Назначить роль «${RN[role]}»?`))return refresh();
  try{
    const{error}=await sb.from('profiles').update({role}).eq('id',el.dataset.id);
    if(error)throw error;
    toast('Роль обновлена');await refresh();
  }catch(err){toast(ru(err));refresh()}
});
let qT=null;
document.addEventListener('input',e=>{
  if(e.target.dataset.in!=='uq')return;
  O.q=e.target.value;clearTimeout(qT);
  qT=setTimeout(()=>refresh().catch(()=>{}),250);
});

function giftFormHTML(){
  return `<div class="adm-row" style="gap:8px;flex-wrap:wrap">
    <input id="gu" class="field-i" placeholder="Логин (пусто = всем)" style="margin:0;flex:1;min-width:160px">
    <input id="gc" class="field-i" type="number" min="1" max="10" value="1" placeholder="Коробок" style="margin:0;width:110px">
    <select id="gn" class="field-i" style="margin:0;width:auto"><option value="dino">Динозаврик</option><option value="gift">Новогодний подарок</option><option value="boy">Мальчик Q</option></select>
    <input id="gch" class="field-i" type="number" min="0" max="100" step="0.01" value="5" placeholder="Шанс %" style="margin:0;width:110px">
    <input id="gco" class="field-i" type="number" min="0" max="1000" value="0" placeholder="Монет" style="margin:0;width:100px">
    <button class="sm-b" data-a="sendgift">Отправить</button></div>
    <p class="hint" style="text-align:left;padding:4px 0 8px">Подарок появится у пользователя в «Календарь → Подарки». Открыть его можно один раз. Шанс на NFT задаёт это поле.</p>`;
}
async function loadTheme(){
  try{const{data}=await sb.rpc('get_app_theme');THEME=data==='christmas'?'christmas':'classic'}catch(e){}
}
function themeHTML(){
  const on=THEME==='christmas';
  return `<div class="ev"><div class="txt">Сейчас: <b>${on?'🎄 Новогодняя':'Классическая'}</b>. Тема меняется для всех сразу. Классическая тема тоже остаётся доступной.</div>
    <div class="foot"><button class="sm-b" data-a="theme" data-v="${on?'classic':'christmas'}">${on?'Вернуть классическую':'🎄 Включить новогоднюю'}</button></div></div>`;
}

async function init(){
  const{data:{session}}=await sb.auth.getSession();
  if(!session){$('#app').innerHTML=loginGateHTML('panel','Панель Quik','Панель доступна владельцу и администрации. Войдите, чтобы продолжить.');return}
  const{data}=await sb.from('profiles').select('*').eq('id',session.user.id).maybeSingle();
  if(!data||!['owner','main_owner','creator','admin'].includes(data.role)){
    $('#app').innerHTML=`<div class="page-wrap"><div class="page"><h2>Нет доступа</h2><p class="hint">Панель доступна владельцу и администрации.</p><a class="btn" href="index.html">В чаты</a></div></div>`;
    return;
  }
  O.me=data;
  await loadTheme();
  await loadUsers();
  if(isTopRole(O.me.role)){await loadLog();await loadGifts();await loadSpaces()}
  paint();
}
init().catch(e=>toast(ru(e)));
