/* Мессенджер: вход только через Quik. Роли (владелец / админ / участник), темы и праздничные события. */
const THEMES={
  default:{name:'Обычная',deco:[]},
  newyear:{name:'🎄 Новый год · адвент-календарь',deco:['❄️','⭐','🎄','✨']},
  easter:{name:'🥚 Пасхальная охота',deco:['🥚','🌷','🐣','🌸']},
  halloween:{name:'🎃 Хэллоуин · trick or treat',deco:['🦇','🎃','🍬','👻']},
};
const SP={slug:'',sp:null,me:null,member:false,isOwner:false,isManager:false,members:[],msgs:[],
  draft:'',modal:null,urls:{},file:null,previewURL:'',busy:false,
  ev:{wallets:{},advent:[],eggs:[],prizes:[],rewards:[],seen:null}};
const MAX_IMG=5*1024*1024;
const show=h=>{$('#app').innerHTML=h};
const card=(t,x,b)=>`<div class="authwrap"><div class="card2"><div style="width:76px;margin:0 auto 8px">${MARK('sm')}</div><div class="logoS" style="font-size:28px">${t}</div><p class="sub2">${x}</p>${b||''}</div></div>`;
const loginBtn=()=>`<a class="btn" href="index.html?next=${encodeURIComponent('space.html?s='+encodeURIComponent(SP.slug))}">Войти через Quik</a>`;
const reloadMsgs=debounce(()=>{if(SP.sp)loadMsgs().then(()=>paintBody()).catch(()=>{})},300);
const reloadEvents=debounce(()=>{if(SP.sp)loadEvents().then(()=>{if(SP.modal==='event'||SP.modal==='settings')paint()}).catch(()=>{})},400);

/* адрес: ?s=название, поддомен название.quick или путь /название */
function slugFromURL(){
  const q=new URLSearchParams(location.search).get('s');
  let s='';
  if(q)s=q;
  else if(location.hostname.endsWith('.quick'))s=location.hostname.split('.')[0];
  else{
    const seg=decodeURIComponent(location.pathname.split('/').filter(Boolean).pop()||'');
    s=/\.html$/i.test(seg)?'':seg;
  }
  s=s.trim().toLowerCase();
  return /^[a-z0-9][a-z0-9-]{2,29}$/.test(s)?s:'';
}
const shownAddr=s=>location.hostname.endsWith('.quick')?`${s.slug}.quick`:`${location.host}${location.pathname.replace(/\/[^/]*$/,'/')}?s=${s.slug}`;
const linkOf=s=>`${siteBase()}space.html?s=${encodeURIComponent(s.slug)}`;
const roleLabel={owner:'👑 владелец',admin:'🛠 админ',member:'участник'};

/* ---------- данные ---------- */
async function loadMsgs(){
  SP.msgs=((await val(sb.from('space_messages')
    .select('id,body,image_path,created_at,sender_id,sender:profiles!sender_id(username,display_name,avatar,role)')
    .eq('space_id',SP.sp.id).order('created_at',{ascending:false}).limit(200)))||[]).reverse();
  await signPaths();
}
async function reloadMembers(){
  SP.members=(await val(sb.from('space_members')
    .select('role,profile:profiles!user_id(id,username,display_name,avatar,role)')
    .eq('space_id',SP.sp.id).order('joined_at')))||[];
  const mine=SP.members.find(m=>m.profile&&m.profile.id===SP.me.id);
  SP.isOwner=mine?.role==='owner';
  SP.isManager=mine?.role==='owner'||mine?.role==='admin';
}
async function loadEvents(){
  const id=SP.sp.id;
  const[w,a,e,p,r]=await Promise.all([
    sb.from('space_wallets').select('user_id,gifts,candies').eq('space_id',id),
    sb.from('space_advent').select('day').eq('space_id',id).eq('user_id',SP.me.id),
    sb.from('space_eggs').select('id,name,prize').eq('space_id',id).order('created_at'),
    sb.from('space_prizes').select('id,name,weight').eq('space_id',id).order('created_at'),
    sb.from('space_rewards').select('id,user_id,title,kind,created_at').eq('space_id',id).order('created_at',{ascending:false}).limit(80),
  ]);
  [w,a,e,p,r].forEach(x=>{if(x.error)throw x.error});
  SP.ev.wallets={};(w.data||[]).forEach(x=>SP.ev.wallets[x.user_id]=x);
  SP.ev.advent=(a.data||[]).map(x=>x.day);
  SP.ev.eggs=e.data||[];
  SP.ev.prizes=p.data||[];
  SP.ev.rewards=r.data||[];
  // новые награды для меня: показываем уведомление (первая загрузка — без уведомлений)
  const mine=SP.ev.rewards.filter(x=>x.user_id===SP.me.id);
  if(SP.ev.seen===null)SP.ev.seen=new Set(mine.map(x=>x.id));
  else mine.filter(x=>!SP.ev.seen.has(x.id)).forEach(x=>{SP.ev.seen.add(x.id);toast('🎁 '+x.title)});
}
async function signPaths(){
  const paths=[...new Set([...SP.msgs.map(m=>m.image_path),SP.sp.avatar_path].filter(p=>p&&!SP.urls[p]))];
  if(!paths.length)return;
  const{data}=await sb.storage.from('space-media').createSignedUrls(paths,3600);
  (data||[]).forEach(d=>{if(d.signedUrl)SP.urls[d.path]=d.signedUrl});
}
/* состояние: ok | login | missing | noaccess | banned */
async function loadAll(){
  const{data:{session}}=await sb.auth.getSession();
  if(!session)return'login';
  const me=await val(sb.from('profiles').select('id,username,display_name,avatar,role,banned').eq('id',session.user.id).maybeSingle());
  if(!me)return'login';
  if(me.banned){await sb.auth.signOut();return'banned'}
  SP.me=me;
  const found=await val(sb.rpc('resolve_space',{p_slug:SP.slug}));
  if(!found||!found.length)return'missing';
  SP.sp={id:found[0].id,name:found[0].name,slug:found[0].slug};
  const mem=await val(sb.from('space_members').select('role').eq('space_id',SP.sp.id).eq('user_id',me.id).maybeSingle());
  SP.member=!!mem;
  if(!SP.member)return'noaccess';
  SP.sp=await val(sb.from('spaces').select('id,name,slug,avatar_path,theme,kaleido_cost,owner:profiles!owner_id(username)').eq('id',SP.sp.id).maybeSingle());
  await reloadMembers();
  await loadMsgs();
  await loadEvents();
  return'ok';
}

/* ---------- экраны входа ---------- */
async function showState(st){
  if(st==='login'){
    const f=await val(sb.rpc('resolve_space',{p_slug:SP.slug})).catch(()=>[]);
    const name=f&&f.length?f[0].name:'Мессенджер';
    return show(card(esc(name),'Вход только через аккаунт Quik. Отдельного пароля у мессенджера нет.',loginBtn()));
  }
  if(st==='missing')return show(card('Мессенджер не найден','Проверьте адрес ссылки.','<a class="btn" href="index.html">В Quik</a>'));
  if(st==='banned')return show(card('Аккаунт заблокирован','Администрация Quik ограничила доступ.','<a class="btn" href="index.html">В Quik</a>'));
  if(st==='noaccess')return show(card(esc(SP.sp.name),`Вы не участник. Попросите администратора мессенджера добавить вас по логину <b>@${esc(SP.me.username)}</b>.`,'<a class="btn g" href="index.html">В Quik</a>'));
}

/* ---------- разметка ---------- */
function avatarHTML(){
  const url=SP.sp.avatar_path&&SP.urls[SP.sp.avatar_path];
  if(url)return `<div class="av sm" style="overflow:hidden;padding:0"><img src="${esc(url)}" alt="" style="width:100%;height:100%;object-fit:cover"></div>`;
  return `<div class="av sm" style="${grad(SP.sp.name)}">${esc(SP.sp.name.slice(0,1).toUpperCase())}</div>`;
}
function bodyHTML(){
  if(!SP.msgs.length)return'<div class="hint">Пока пусто. Напишите первым 👋</div>';
  let h='',last='';
  SP.msgs.forEach(m=>{
    const d=dayL(m.created_at);
    if(d!==last){last=d;h+=`<div class="day">${d}</div>`}
    const mine=m.sender_id===SP.me.id,can=mine||SP.isManager;
    const img=m.image_path
      ?(SP.urls[m.image_path]?`<a href="${esc(SP.urls[m.image_path])}" target="_blank" rel="noopener"><img class="msg-img" src="${esc(SP.urls[m.image_path])}" alt="Картинка" loading="lazy"></a>`:'<div class="sub" style="padding:6px 0">Картинка загружается…</div>')
      :'';
    h+=`<div class="bub ${mine?'me':''}">${!mine?`<div class="who">${esc(nameOf(m.sender))}${roleB(m.sender)}</div>`:''}${img}${esc(m.body)}<div class="tm">${can?`<button class="del" data-a="delmsg" data-id="${m.id}" title="Удалить">🗑</button>`:''}${tm(m.created_at)}</div></div>`;
  });
  return h;
}
function composerHTML(){
  const pend=SP.file
    ?`<div class="pend"><img src="${esc(SP.previewURL)}" alt=""><div class="meta sub" style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(SP.file.name)}</div><button class="ib" data-a="dropfile" title="Убрать картинку">✕</button></div>`:'';
  return `${pend}<div class="cmp"><button class="ib" data-a="attach" title="Прикрепить картинку">📎</button><textarea id="mt" rows="1" placeholder="Сообщение" data-in="mt">${esc(SP.draft)}</textarea><button class="send" data-a="send" ${SP.busy?'disabled':''}>➤</button></div>`;
}
function decoHTML(){
  const list=THEMES[SP.sp.theme]?.deco||[];
  if(!list.length)return'';
  let h='';
  for(let i=0;i<18;i++){
    const e=list[i%list.length],left=(i*37)%100,dur=9+(i*7)%7,delay=-((i*5)%11);
    h+=`<i style="--e:'${e}';left:${left}%;animation-duration:${dur}s;animation-delay:${delay}s"></i>`;
  }
  return `<div class="deco" aria-hidden="true">${h}</div>`;
}
function mainHTML(){
  const s=SP.sp,th=s.theme||'default';
  return `<div class="space-wrap th-${th}">${decoHTML()}
  <header class="chead">${SP.isManager?`<button class="ib" data-a="pickavatar" title="Сменить картинку" style="width:auto;height:auto;padding:0;background:none">${avatarHTML()}</button>`:avatarHTML()}
    <div class="ct"><div class="cn">${esc(s.name)}</div><div class="cs">${esc(shownAddr(s))} · ${THEMES[th]?.name||''}</div></div>
    <button class="ib" data-a="call" title="Звонок">📞<span id="callbadge" class="badge"></span></button>
    ${th!=='default'?`<button class="ib" data-a="event" title="Событие">${th==='newyear'?'🎄':th==='easter'?'🧺':'🍬'}</button>`:''}
    <button class="ib" data-a="members" title="Участники">👥</button>
    ${SP.isManager?'<button class="ib" data-a="settings" title="Настройки">⚙️</button>':''}</header>
  <div id="callslot">${typeof bannerHTML==='function'?bannerHTML():''}</div>
  <div class="body" id="body">${bodyHTML()}</div>
  ${composerHTML()}
  ${modalHTML()}
  <input id="mf" type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden>
  <input id="af" type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden></div>`;
}
function modalHTML(){
  if(!SP.modal)return'';
  const titles={members:'Участники',event:'Событие',settings:'Настройки'};
  const body={members:membersHTML,event:eventHTML,settings:settingsHTML}[SP.modal]();
  return `<div class="mbg" data-a="closebg"><div class="modal"><div class="mh"><span>${titles[SP.modal]}</span><button class="ib" data-a="closemodal">✕</button></div>${body}</div></div>`;
}

/* участники и роли */
function membersHTML(){
  const rows=SP.members.map(m=>{
    const p=m.profile||{username:'?'};
    const canRm=(m.role==='member'&&SP.isManager)||(m.role==='admin'&&SP.isOwner);
    const badge=m.role==='owner'?'<span class="rb" title="Владелец">👑</span>':m.role==='admin'?'<span class="rb" title="Админ">🛠</span>':'';
    return `<div class="urow">${avEl(p,'sm')}<div class="meta"><div class="nm">${esc(nameOf(p))} ${badge}</div><div class="sub">@${esc(p.username)} · ${roleLabel[m.role]}</div></div>${canRm?`<button class="sm-g" data-a="rmm" data-id="${p.id}" style="color:#ff6b8a">✕</button>`:''}</div>`;
  }).join('');
  const add=SP.isManager?`<label class="lbl">Добавить по логину<div class="row2" style="margin-top:6px"><input id="addu" class="field-i" placeholder="логин" maxlength="20" style="margin:0"><button class="sm-b" data-a="addm">Добавить</button></div></label>`:'';
  return `<div class="urow"><div class="meta"><div class="sub">Ссылка на мессенджер</div><div class="nm" style="word-break:break-all;font-size:14px">${esc(linkOf(SP.sp))}</div></div><button class="sm-g" data-a="copy">Копировать</button></div>
    <p class="sub" style="margin:8px 0">Владелец: @${esc(SP.sp.owner?.username||'?')} · участников: ${SP.members.length}</p>
    ${add}<div style="margin-top:12px">${rows}</div>`;
}

/* настройки (админы): тема и стоимость спина; владелец назначает админов */
function settingsHTML(){
  const opts=Object.entries(THEMES).map(([k,v])=>`<option value="${k}" ${SP.sp.theme===k?'selected':''}>${v.name}</option>`).join('');
  const roles=SP.isOwner?`<div class="sec" style="padding-left:0">Администраторы</div>${SP.members.filter(m=>m.role!=='owner').map(m=>`<div class="urow"><div class="meta"><div class="nm">${esc(nameOf(m.profile))}</div><div class="sub">@${esc(m.profile?.username||'?')}</div></div><select class="field-i" data-a="role" data-id="${m.profile?.id}" style="width:auto;margin:0;padding:8px 10px"><option value="member" ${m.role==='member'?'selected':''}>участник</option><option value="admin" ${m.role==='admin'?'selected':''}>админ</option></select></div>`).join('')||'<div class="hint">Участников пока нет</div>'}`:'';
  return `<label class="lbl">Тема мессенджера<select id="th" class="field-i">${opts}</select></label>
    <label class="lbl">Конфеток за один спин калейдоскопа<input id="kc" class="field-i" type="number" min="1" max="100" value="${SP.sp.kaleido_cost}"></label>
    <div style="height:8px"></div><button class="btn" data-a="savetheme">Сохранить</button>
    <div style="height:8px"></div><button class="btn g" data-a="pickavatar">🖼 Картинка мессенджера</button>
    ${roles}`;
}

/* события по теме */
function targetOptions(){
  return '<option value="">Всем участникам</option>'+SP.members.map(m=>`<option value="${m.profile?.id}">@${esc(m.profile?.username||'?')}</option>`).join('');
}
function myRewards(kinds){
  const list=SP.ev.rewards.filter(r=>r.user_id===SP.me.id&&kinds.includes(r.kind)).slice(0,15);
  return list.length?list.map(r=>`<div class="log">${tm(r.created_at)} · ${esc(r.title)}</div>`).join(''):'<div class="hint">Пока ничего</div>';
}
function eventHTML(){
  const th=SP.sp.theme,w=SP.ev.wallets[SP.me.id]||{gifts:0,candies:0};
  if(th==='newyear'){
    const last=SP.ev.advent.length?Math.max(...SP.ev.advent):0,next=last+1;
    const doors=Array.from({length:24},(_,i)=>i+1).map(d=>{
      const open=d<=last,can=d===next&&w.gifts>=1;
      return `<button class="door ${open?'open':''}" data-a="openday" data-d="${d}" ${can?'':'disabled'}>${open?'✨':d}</button>`;
    }).join('');
    return `<p class="sub" style="margin:0 0 10px">🎁 подарков: <b>${w.gifts}</b> · открыто дней: ${last} из 24</p>
      <p class="hint" style="text-align:left;padding:0 0 10px">Чтобы открыть следующий день, нужен один подарок. Подарки выдаёт администратор.</p>
      <div class="doors">${doors}</div>
      ${SP.isManager?`<div class="sec" style="padding-left:0">Выдать подарки</div>${grantForm('gifts')}`:''}
      <div class="sec" style="padding-left:0">Мои открытия</div>${myRewards(['advent','gifts'])}`;
  }
  if(th==='easter'){
    const eggs=SP.ev.eggs.map(e=>`<div class="urow"><div class="meta"><div class="nm">🥚 ${esc(e.name)}</div><div class="sub">приз: ${esc(e.prize)}</div></div>${SP.isManager?`<button class="sm-b" data-a="drop" data-id="${e.id}">Дроп</button><button class="sm-g" data-a="delegg" data-id="${e.id}" style="color:#ff6b8a">✕</button>`:''}</div>`).join('');
    return `<div class="basket">🧺</div><p class="sub" style="text-align:center;margin:0 0 8px">В лукошке яиц: ${SP.ev.eggs.length}</p>
      <div>${eggs||'<div class="hint">Лукошко пустое. Администратор положит туда яйца.</div>'}</div>
      ${SP.isManager?`<div class="sec" style="padding-left:0">Положить яйцо</div>
        <input id="en" class="field-i" maxlength="40" placeholder="Название яйца, например «Золотое»">
        <input id="ep" class="field-i" maxlength="80" placeholder="Приз, например «Значок»">
        <button class="sm-b" data-a="addegg">Положить в лукошко</button>
        <label class="lbl">Кому выдать дроп<select id="dto" class="field-i">${targetOptions()}</select></label>
        <p class="hint" style="text-align:left;padding:4px 0">Дроп выдаёт приз и переводит тему в пасхальную.</p>`:''}
      <div class="sec" style="padding-left:0">Мои награды</div>${myRewards(['egg'])}`;
  }
  if(th==='halloween'){
    const total=SP.ev.prizes.reduce((s,p)=>s+p.weight,0)||1;
    const cost=SP.sp.kaleido_cost;
    const prizes=SP.ev.prizes.map(p=>`<div class="urow"><div class="meta"><div class="nm">🎁 ${esc(p.name)}</div><div class="sub">шанс ≈ ${Math.round(p.weight/total*100)}%</div></div>${SP.isManager?`<button class="sm-g" data-a="delprize" data-id="${p.id}" style="color:#ff6b8a">✕</button>`:''}</div>`).join('');
    return `<p class="sub" style="margin:0 0 6px">🍬 конфеток: <b>${w.candies}</b> · спин стоит ${cost}</p>
      <button class="btn" data-a="spin" ${w.candies>=cost&&SP.ev.prizes.length?'':'disabled'}>🌀 Крутить калейдоскоп</button>
      <div class="sec" style="padding-left:0">Призы</div>${prizes||'<div class="hint">Призов пока нет</div>'}
      ${SP.isManager?`<div class="sec" style="padding-left:0">Добавить приз</div>
        <input id="pn" class="field-i" maxlength="80" placeholder="Название приза">
        <div class="row2"><input id="pw" class="field-i" type="number" min="1" max="100" value="10" placeholder="Вес (чем больше, тем чаще)" style="margin:0"><button class="sm-b" data-a="addprize">Добавить</button></div>
        <div class="sec" style="padding-left:0">Выдать конфетки</div>${grantForm('candies')}`:''}
      <div class="sec" style="padding-left:0">Мои призы</div>${myRewards(['kaleido','candies'])}`;
  }
  return '<div class="hint">В обычной теме событий нет. Администратор может включить новогоднюю, пасхальную или хэллоуинскую тему в настройках.</div>';
}
function grantForm(kind){
  return `<label class="lbl">Кому<select id="gto" class="field-i">${targetOptions()}</select></label>
    <div class="row2" style="margin-top:6px"><input id="gcount" class="field-i" type="number" min="1" max="100" value="1" style="margin:0"><button class="sm-b" data-a="grant" data-k="${kind}">${kind==='gifts'?'Выдать подарки':'Выдать конфетки'}</button></div>`;
}

function paint(){
  const t=$('#mt');if(t)SP.draft=t.value;
  show(mainHTML());
  const b=$('#body');if(b)b.scrollTop=b.scrollHeight;
  if(typeof afterPaint==='function')afterPaint();
}
function paintBody(force){
  const b=$('#body');if(!b)return paint();
  const near=b.scrollHeight-b.scrollTop-b.clientHeight<140;
  b.innerHTML=bodyHTML();
  if(force||near)b.scrollTop=b.scrollHeight;
}

/* ---------- картинки ---------- */
async function uploadImage(file,kind){
  if(!/^image\/(png|jpeg|webp|gif)$/.test(file.type))throw new Error('Загрузите PNG, JPG, WebP или GIF');
  if(file.size>MAX_IMG)throw new Error('Картинка больше 5 МБ');
  const ext=file.type.split('/')[1].replace('jpeg','jpg');
  const path=`${SP.sp.id}/${kind}/${crypto.randomUUID()}.${ext}`;
  const{error}=await sb.storage.from('space-media').upload(path,file,{contentType:file.type,upsert:false});
  if(error)throw error;
  return path;
}
function clearFile(){
  if(SP.previewURL)URL.revokeObjectURL(SP.previewURL);
  SP.file=null;SP.previewURL='';
}

/* ---------- сообщения ---------- */
async function sendMsg(){
  if(SP.busy)return;
  const t=$('#mt');const body=(t?.value||'').trim().slice(0,2000);
  if(!body&&!SP.file)return;
  SP.busy=true;
  try{
    const image_path=SP.file?await uploadImage(SP.file,'msg'):null;
    const{error}=await sb.from('space_messages').insert({space_id:SP.sp.id,sender_id:SP.me.id,body,image_path});
    if(error)throw error;
    if(t)t.value='';SP.draft='';clearFile();
    await loadMsgs();paint();
  }finally{SP.busy=false}
}

/* ---------- действия ---------- */
const fieldVal=id=>($(`#${id}`)?.value||'').trim();
async function act(a,el){
  const id=el.dataset.id;
  switch(a){
    case 'send':return sendMsg();
    case 'attach':return $('#mf').click();
    case 'dropfile':clearFile();return paint();
    case 'pickavatar':return $('#af').click();
    case 'call':return CALL.on?null:join();
    case 'mic':return toggleMic();
    case 'cam':return toggleCam();
    case 'calleave':return leave();
    case 'copy':{
      const url=linkOf(SP.sp);
      try{await navigator.clipboard.writeText(url);toast('Ссылка скопирована')}catch(e){toast(url)}
      return;
    }
    case 'members':case 'event':case 'settings':SP.modal=a;return paint();
    case 'closemodal':SP.modal=null;return paint();
    case 'addm':{
      const u=fieldVal('addu');if(!u)return toast('Введите логин');
      const name=await val(sb.rpc('space_add_member',{p_space:SP.sp.id,p_username:u}));
      toast('Добавлен @'+name);await reloadMembers();return paint();
    }
    case 'rmm':{
      if(!confirm('Удалить участника из мессенджера?'))return;
      await val(sb.rpc('space_remove_member',{p_space:SP.sp.id,p_user:id}));
      await reloadMembers();return paint();
    }
    case 'savetheme':{
      await val(sb.rpc('set_space_theme',{p_space:SP.sp.id,p_theme:fieldVal('th'),p_kaleido_cost:parseInt(fieldVal('kc'),10)||null}));
      toast('Тема сохранена');await refreshAll();return;
    }
    case 'grant':{
      const target=$('#gto').value||null;
      const count=parseInt(fieldVal('gcount'),10);
      await val(sb.rpc('grant_space_currency',{p_space:SP.sp.id,p_user:target,p_kind:el.dataset.k,p_count:count}));
      toast('Выдано');await loadEvents();return paint();
    }
    case 'openday':{
      await val(sb.rpc('open_advent_day',{p_space:SP.sp.id,p_day:parseInt(el.dataset.d,10)}));
      toast('День открыт ✨');await loadEvents();return paint();
    }
    case 'addegg':{
      const n=fieldVal('en'),p=fieldVal('ep');
      if(!n||!p)return toast('Укажите название и приз');
      await val(sb.rpc('add_space_egg',{p_space:SP.sp.id,p_name:n,p_prize:p}));
      await loadEvents();return paint();
    }
    case 'delegg':{
      await val(sb.rpc('remove_space_egg',{p_space:SP.sp.id,p_egg:id}));
      await loadEvents();return paint();
    }
    case 'drop':{
      const target=$('#dto').value||null;
      const prize=await val(sb.rpc('drop_space_egg',{p_space:SP.sp.id,p_egg:id,p_user:target}));
      toast('🥚 Дроп: '+prize);await refreshAll();return;
    }
    case 'addprize':{
      const n=fieldVal('pn'),w=parseInt(fieldVal('pw'),10);
      if(!n)return toast('Укажите название приза');
      await val(sb.rpc('add_space_prize',{p_space:SP.sp.id,p_name:n,p_weight:w}));
      await loadEvents();return paint();
    }
    case 'delprize':{
      await val(sb.rpc('remove_space_prize',{p_space:SP.sp.id,p_prize:id}));
      await loadEvents();return paint();
    }
    case 'spin':{
      const prize=await val(sb.rpc('spin_kaleido',{p_space:SP.sp.id}));
      toast('🎃 Выпало: '+prize);await loadEvents();return paint();
    }
    case 'delmsg':{
      if(!confirm('Удалить сообщение?'))return;
      await val(sb.from('space_messages').delete().eq('id',id));
      await loadMsgs();return paintBody();
    }
  }
}

document.addEventListener('click',async e=>{
  const el=e.target.closest('[data-a]');if(!el)return;
  if(el.dataset.a==='closebg'&&e.target!==el)return;
  if(el.matches('select'))return;
  try{await act(el.dataset.a,el)}catch(err){toast(ru(err))}
});
document.addEventListener('change',async e=>{
  const el=e.target;
  if(el.dataset&&el.dataset.a==='role'){
    try{
      await val(sb.rpc('set_space_role',{p_space:SP.sp.id,p_user:el.dataset.id,p_role:el.value}));
      toast('Роль обновлена');await reloadMembers();paint();
    }catch(err){toast(ru(err));paint()}
    return;
  }
  const f=el.files&&el.files[0];if(!f)return;
  try{
    if(el.id==='mf'){
      if(!/^image\//.test(f.type))throw new Error('Можно прикрепить только картинку');
      if(f.size>MAX_IMG)throw new Error('Картинка больше 5 МБ');
      clearFile();SP.file=f;SP.previewURL=URL.createObjectURL(f);
      el.value='';return paint();
    }
    if(el.id==='af'){
      const path=await uploadImage(f,'avatar');
      await val(sb.rpc('set_space_avatar',{p_space:SP.sp.id,p_path:path}));
      SP.sp.avatar_path=path;await signPaths();
      toast('Картинка мессенджера обновлена');
      el.value='';return paint();
    }
  }catch(err){toast(ru(err))}
});
document.addEventListener('input',e=>{if(e.target.id==='mt')SP.draft=e.target.value});
document.addEventListener('keydown',e=>{
  if(e.target.id==='mt'&&e.key==='Enter'&&!e.shiftKey&&!/Android|iPhone/i.test(navigator.userAgent)){
    e.preventDefault();sendMsg().catch(err=>toast(ru(err)));
  }
  if(e.key==='Escape'&&SP.modal){SP.modal=null;paint()}
});

/* ---------- реальное время (RLS отдаёт события только участникам) ---------- */
async function refreshAll(){
  const st=await loadAll();
  if(st!=='ok')return showState(st);
  paint();
}
function startRT(){
  sb.channel('space-live')
    .on('postgres_changes',{event:'*',schema:'public',table:'space_messages'},()=>reloadMsgs())
    .on('postgres_changes',{event:'*',schema:'public',table:'space_members'},()=>{refreshAll().catch(()=>{})})
    .on('postgres_changes',{event:'*',schema:'public',table:'spaces'},()=>{refreshAll().catch(()=>{})})
    .on('postgres_changes',{event:'*',schema:'public',table:'space_wallets'},()=>reloadEvents())
    .on('postgres_changes',{event:'*',schema:'public',table:'space_rewards'},()=>reloadEvents())
    .on('postgres_changes',{event:'*',schema:'public',table:'space_eggs'},()=>reloadEvents())
    .subscribe();
}

/* ---------- старт ---------- */
async function init(){
  SP.slug=slugFromURL();
  if(!SP.slug)return show(card('Адрес не указан','Откройте ссылку мессенджера вида сайт/название.','<a class="btn" href="index.html">В Quik</a>'));
  const st=await loadAll();
  if(st!=='ok')return showState(st);
  paint();startRT();watch();
}
init().catch(e=>toast(ru(e)));
