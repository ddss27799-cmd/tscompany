/* Поддержка: обращение пользователя и панель сотрудников */
const STAFF=['owner','admin','moderator'];
const P={me:null,staff:false,tickets:[],cur:null,msgs:[],draft:''};
let rt=null;

async function loadProfile(){
  const{data:{session}}=await sb.auth.getSession();
  if(!session)return null;
  const{data}=await sb.from('profiles').select('*').eq('id',session.user.id).maybeSingle();
  return data||null;
}
async function loadTickets(){
  if(P.staff){
    P.tickets=(await val(sb.from('support_tickets').select('id,user_id,assigned_to,created_at,profiles:user_id(username,display_name,avatar,role)').order('created_at',{ascending:false})))||[];
  }else{
    const t=await val(sb.from('support_tickets').select('id,user_id,assigned_to,created_at,assigned:profiles!assigned_to(username,display_name,avatar)').eq('user_id',P.me.id).maybeSingle());
    P.tickets=t?[t]:[];
  }
  if(P.cur&&!P.tickets.some(t=>t.id===P.cur)){P.cur=null;P.msgs=[]}
  if(!P.staff&&P.tickets.length&&!P.cur)P.cur=P.tickets[0].id;
}
async function loadMsgs(){
  P.msgs=P.cur?((await val(sb.from('support_messages').select('id,body,kind,created_at,sender_id,sender:profiles!sender_id(username,display_name)').eq('ticket_id',P.cur).order('created_at')))||[]):[];
}

function listHTML(){
  if(!P.tickets.length)return'<div class="hint">Открытых обращений нет</div>';
  return P.tickets.map(t=>{
    const p=t.profiles||{username:'?',avatar:'?'};
    return`<div class="item ${t.id===P.cur?'on':''}" data-a="open" data-id="${t.id}">${avEl(p,'sm')}<div class="meta"><div class="nm">${esc(p.display_name||p.username)}</div><div class="sub">@${esc(p.username)} · ${dayL(t.created_at)} ${tm(t.created_at)}</div></div></div>`;
  }).join('');
}
function msgsHTML(){
  if(!P.msgs.length)return'<div class="hint">Пока пусто. Напишите сообщение 👋</div>';
  let last='';
  return P.msgs.map(m=>{
    const d=dayL(m.created_at);
    const dh=d!==last?(last=d,`<div class="day">${d}</div>`):'';
    if(m.kind==='system')return dh+`<div class="day" style="white-space:normal;max-width:90%;text-align:center">${esc(m.body)}</div>`;
    if(m.kind==='reset_link')return dh+`<div class="bub"><div class="who">Сброс пароля</div>Нажмите кнопку и задайте новый пароль. Ссылка одноразовая и действует около часа.<div style="margin-top:10px"><a class="sm-b" href="${esc(m.body)}" style="display:inline-block;text-decoration:none">Задать новый пароль</a></div></div>`;
    const mine=m.sender_id===P.me.id;
    const who=mine?'':`<div class="who">${P.staff?esc(m.sender?.username||'пользователь'):'Поддержка'}</div>`;
    return dh+`<div class="bub ${mine?'me':''}">${who}${esc(m.body)}<div class="tm">${tm(m.created_at)}</div></div>`;
  }).join('');
}
function chatHTML(cur){
  const sp=P.staff?cur.profiles:cur.assigned;
  const name=sp?(sp.display_name||sp.username):'Поддержка';
  const sub=P.staff?(sp?'@'+sp.username:''):'Ваш модератор · отвечает в этом чате';
  const av=sp?avEl(sp,'sm'):`<div class="av sm" style="background:linear-gradient(135deg,#7b61ff,#ff5fa2)">🛟</div>`;
  const btns=P.staff?`<button class="sm-g" data-a="resetlink" title="Отправить пользователю ссылку для сброса пароля">🔗 Сброс пароля</button><button class="sm-g" data-a="closet" style="color:#ff6b8a">🗑 Закрыть и удалить</button>`:'';
  return`<header class="chead">${P.staff?'<button class="ib sup-back" data-a="unselect">‹</button>':''}${av}<div class="ct"><div class="cn">${esc(name)}</div><div class="cs">${esc(sub)}</div></div>${btns}</header>
  <div class="body" id="msgs">${msgsHTML()}</div>
  <div class="cmp"><textarea id="st" rows="1" placeholder="Сообщение в поддержку" data-in="st">${esc(P.draft)}</textarea><button class="send" data-a="send">➤</button></div>`;
}
function emptyHTML(){
  if(P.staff)return'<div class="empty-pane"><h2>Обращения</h2><p>Выберите обращение слева. Обращения создают пользователи.</p></div>';
  return`<div class="empty-pane"><div class="mark">${MARK('sp')}</div><h2>Поддержка</h2><p>Опишите проблему, модератор ответит прямо в этом чате. Переписку видите только вы и поддержка.</p><button class="btn" style="max-width:280px;margin:0 auto" data-a="newticket">✉️ Написать в поддержку</button></div>`;
}
function pageHTML(){
  const cur=P.tickets.find(t=>t.id===P.cur);
  const list=P.staff?`<aside class="tlist" id="tlist">${listHTML()}</aside>`:'';
  return`<div class="page-wrap"><header class="topbar"><a class="ib" href="index.html" title="В чаты">‹</a><div class="brand">${qBrand('support')}Поддержка</div><div class="sp"></div>${P.staff?'<span class="sub">панель сотрудников</span>':''}</header>
  <div class="sup ${P.staff?'staff':''} ${cur?'open':''}">${list}<section class="tview">${cur?chatHTML(cur):emptyHTML()}</section></div></div>`;
}
function paint(){
  const d=$('#st');if(d)P.draft=d.value;
  const old=$('#msgs');const near=!old||old.scrollHeight-old.scrollTop-old.clientHeight<140;
  $('#app').innerHTML=pageHTML();
  const b=$('#msgs');if(b&&near)b.scrollTop=b.scrollHeight;
}
function refreshPartial(){
  const m=$('#msgs');
  if(!m)return paint();
  const near=m.scrollHeight-m.scrollTop-m.clientHeight<140;
  m.innerHTML=msgsHTML();
  const l=$('#tlist');if(l)l.innerHTML=listHTML();
  if(near)m.scrollTop=m.scrollHeight;
}

async function act(a,el){
  const id=el?.dataset.id;
  if(a==='newticket'){
    const{data,error}=await sb.from('support_tickets').insert({user_id:P.me.id}).select().single();
    if(error)return toast(error.code==='23505'?'У вас уже есть открытое обращение':ru(error));
    P.tickets=[data];P.cur=data.id;P.msgs=[];P.draft='';return paint();
  }
  if(a==='open'){P.cur=id;P.draft='';await loadMsgs();return paint()}
  if(a==='unselect'){P.cur=null;return paint()}
  if(a==='send'){
    const t=$('#st');const body=(t?.value||'').trim().slice(0,2000);if(!body)return;
    const{error}=await sb.from('support_messages').insert({ticket_id:P.cur,sender_id:P.me.id,kind:'text',body});
    if(error)throw error;
    P.draft='';await loadMsgs();return paint();
  }
  if(a==='resetlink'){
    if(!confirm('Отправить пользователю ссылку для сброса пароля? Пароль вы не увидите, его задаёт сам пользователь.'))return;
    const{error}=await sb.functions.invoke('send-reset-link',{body:{ticket_id:P.cur}});
    if(error)throw new Error('Не удалось отправить ссылку. Проверьте, что функция send-reset-link развёрнута');
    toast('Ссылка отправлена пользователю');await loadMsgs();return paint();
  }
  if(a==='closet'){
    if(!confirm('Закрыть обращение? Вся переписка будет удалена без возможности восстановления.'))return;
    const{error}=await sb.from('support_tickets').delete().eq('id',P.cur);
    if(error)throw error;
    toast('Обращение закрыто, переписка удалена');
    P.cur=null;P.msgs=[];await loadTickets();return paint();
  }
}

const onChangeD=debounce(()=>onChange(),300);
async function onChange(){
  try{
    await loadTickets();
    if(!P.cur)return paint();
    await loadMsgs();
    refreshPartial();
  }catch(e){}
}
function startRT(){
  rt=sb.channel('support-live')
    .on('postgres_changes',{event:'*',schema:'public',table:'support_messages'},onChangeD)
    .on('postgres_changes',{event:'*',schema:'public',table:'support_tickets'},onChangeD)
    .subscribe();
}

document.addEventListener('click',async e=>{
  const el=e.target.closest('[data-a]');if(!el)return;
  try{await act(el.dataset.a,el)}catch(err){toast(ru(err))}
});
document.addEventListener('input',e=>{if(e.target.id==='st')P.draft=e.target.value});
document.addEventListener('keydown',e=>{
  if(e.target.id==='st'&&e.key==='Enter'&&!e.shiftKey&&!/Android|iPhone/i.test(navigator.userAgent)){
    e.preventDefault();act('send').catch(err=>toast(ru(err)));
  }
});

async function init(){
  P.me=await loadProfile();
  if(!P.me){
    $('#app').innerHTML=`<div class="page-wrap"><div class="page"><h2>Нужен вход</h2><p class="hint">Войдите в аккаунт, чтобы написать в поддержку.</p><a class="btn" href="index.html">Перейти ко входу</a></div></div>`;
    return;
  }
  P.staff=STAFF.includes(P.me.role);
  await loadTickets();await loadMsgs();paint();startRT();
}
init().catch(e=>toast(ru(e)));
