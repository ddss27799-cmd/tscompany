/* Мессенджер: вход только через аккаунт Quik, писать и смотреть могут участники.
   Картинки хранятся в приватном хранилище и открываются по временным ссылкам. */
const SP={slug:'',sp:null,me:null,member:false,isOwner:false,members:[],msgs:[],draft:'',panel:false,
  urls:{},file:null,previewURL:'',busy:false};
const MAX_IMG=5*1024*1024;
const reloadMsgs=debounce(()=>{if(SP.sp)loadMsgs().then(()=>paintBody()).catch(()=>{})},300);
const show=h=>{$('#app').innerHTML=h};
const card=(t,x,b)=>`<div class="authwrap"><div class="card2"><div style="width:76px;margin:0 auto 8px">${MARK('sm')}</div><div class="logoS" style="font-size:28px">${t}</div><p class="sub2">${x}</p>${b||''}</div></div>`;
const loginBtn=()=>`<a class="btn" href="index.html?next=${encodeURIComponent('space.html?s='+encodeURIComponent(SP.slug))}">Войти через Quik</a>`;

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
/* показываем честный адрес: тот, по которому открыта страница */
const shownAddr=s=>location.hostname.endsWith('.quick')?`${s.slug}.quick`:`${location.host}${location.pathname.replace(/\/[^/]*$/,'/')}?s=${s.slug}`;
const linkOf=s=>`${siteBase()}space.html?s=${encodeURIComponent(s.slug)}`;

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
}
/* временные ссылки на картинки (живут час) */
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
  SP.member=!!mem;SP.isOwner=mem?.role==='owner';
  if(!SP.member)return'noaccess';
  SP.sp=await val(sb.from('spaces').select('id,name,slug,avatar_path,owner:profiles!owner_id(username)').eq('id',SP.sp.id).maybeSingle());
  await reloadMembers();
  await loadMsgs();
  return'ok';
}

/* ---------- экраны ---------- */
async function showState(st){
  if(st==='login'){
    const f=await val(sb.rpc('resolve_space',{p_slug:SP.slug})).catch(()=>[]);
    const name=f&&f.length?f[0].name:'Мессенджер';
    return show(card(esc(name),'Вход только через аккаунт Quik. Отдельного пароля у мессенджера нет.',loginBtn()));
  }
  if(st==='missing')return show(card('Мессенджер не найден','Проверьте адрес ссылки.','<a class="btn" href="index.html">В Quik</a>'));
  if(st==='banned')return show(card('Аккаунт заблокирован','Администрация Quik ограничила доступ.','<a class="btn" href="index.html">В Quik</a>'));
  if(st==='noaccess')return show(card(esc(SP.sp.name),`Вы не участник. Попросите владельца мессенджера добавить вас по логину <b>@${esc(SP.me.username)}</b>.`,'<a class="btn g" href="index.html">В Quik</a>'));
}

function avatarHTML(big){
  const url=SP.sp.avatar_path&&SP.urls[SP.sp.avatar_path];
  const cls=big?'av lg':'av sm';
  if(url)return `<div class="${cls}" style="overflow:hidden;padding:0"><img src="${esc(url)}" alt="" style="width:100%;height:100%;object-fit:cover"></div>`;
  return `<div class="${cls}" style="${grad(SP.sp.name)}">${esc(SP.sp.name.slice(0,1).toUpperCase())}</div>`;
}
function bodyHTML(){
  if(!SP.msgs.length)return'<div class="hint">Пока пусто. Напишите первым 👋</div>';
  let h='',last='';
  SP.msgs.forEach(m=>{
    const d=dayL(m.created_at);
    if(d!==last){last=d;h+=`<div class="day">${d}</div>`}
    const mine=m.sender_id===SP.me.id,can=mine||SP.isOwner;
    const img=m.image_path
      ?(SP.urls[m.image_path]?`<a href="${esc(SP.urls[m.image_path])}" target="_blank" rel="noopener"><img class="msg-img" src="${esc(SP.urls[m.image_path])}" alt="Картинка" loading="lazy"></a>`:'<div class="sub" style="padding:6px 0">Картинка загружается…</div>')
      :'';
    h+=`<div class="bub ${mine?'me':''}">${!mine?`<div class="who">${esc(nameOf(m.sender))}${roleB(m.sender)}</div>`:''}${img}${esc(m.body)}<div class="tm">${can?`<button class="del" data-a="delmsg" data-id="${m.id}" title="Удалить">🗑</button>`:''}${tm(m.created_at)}</div></div>`;
  });
  return h;
}
function panelHTML(){
  const rows=SP.members.map(m=>{
    const p=m.profile||{username:'?'};
    const canRm=SP.isOwner&&m.role!=='owner';
    return `<div class="urow">${avEl(p,'sm')}<div class="meta"><div class="nm">${esc(nameOf(p))} ${m.role==='owner'?'<span class="rb" title="Владелец мессенджера">👑</span>':''}</div><div class="sub">@${esc(p.username)}</div></div>${canRm?`<button class="sm-g" data-a="rmm" data-id="${p.id}" style="color:#ff6b8a">✕</button>`:''}</div>`;
  }).join('');
  const own=SP.isOwner
    ?`<div style="margin:8px 0"><button class="sm-b" data-a="pickavatar">🖼 Картинка мессенджера</button></div>
      <label class="lbl">Добавить по логину<div class="row2" style="margin-top:6px"><input id="addu" class="field-i" placeholder="логин" maxlength="20" style="margin:0"><button class="sm-b" data-a="addm">Добавить</button></div></label>`
    :'<p class="hint" style="text-align:left;padding:0 0 6px">Добавлять участников и менять картинку может владелец мессенджера.</p>';
  return `<div class="mbg" data-a="closebg"><div class="modal"><div class="mh"><span>${esc(SP.sp.name)}</span><button class="ib" data-a="closepanel">✕</button></div>
    <p class="sub" style="margin:0 0 6px">Владелец: @${esc(SP.sp.owner?.username||'?')} · участников: ${SP.members.length}</p>
    ${own}<div style="margin-top:12px">${rows}</div></div></div>`;
}
function composerHTML(){
  const pend=SP.file
    ?`<div class="pend"><img src="${esc(SP.previewURL)}" alt=""><div class="meta sub" style="flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(SP.file.name)}</div><button class="ib" data-a="dropfile" title="Убрать картинку">✕</button></div>`:'';
  return `${pend}<div class="cmp"><button class="ib" data-a="attach" title="Прикрепить картинку">📎</button><textarea id="mt" rows="1" placeholder="Сообщение" data-in="mt">${esc(SP.draft)}</textarea><button class="send" data-a="send" ${SP.busy?'disabled':''}>➤</button></div>`;
}
function mainHTML(){
  const s=SP.sp;
  return `<div class="space-wrap">
  <header class="chead"><button class="ib" data-a="${SP.isOwner?'pickavatar':'noop'}" title="${SP.isOwner?'Сменить картинку мессенджера':''}" style="width:auto;height:auto;padding:0;background:none">${avatarHTML(false)}</button>
    <div class="ct"><div class="cn">${esc(s.name)}</div><div class="cs">${esc(shownAddr(s))} · участников: ${SP.members.length}</div></div>
    <button class="ib" data-a="call" title="Звонок">📞<span id="callbadge" class="badge"></span></button>
    <button class="ib" data-a="copy" title="Скопировать ссылку">🔗</button>
    <button class="ib" data-a="panel" title="Участники">👥</button></header>
  <div id="callslot">${typeof bannerHTML==='function'?bannerHTML():''}</div>
  <div class="body" id="body">${bodyHTML()}</div>
  ${composerHTML()}
  ${SP.panel?panelHTML():''}
  <input id="mf" type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden>
  <input id="af" type="file" accept="image/png,image/jpeg,image/webp,image/gif" hidden></div>`;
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

/* ---------- действия ---------- */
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
async function act(a,el){
  const id=el.dataset.id;
  switch(a){
    case 'send':return sendMsg();
    case 'call':return CALL.on?null:join();
    case 'mic':return toggleMic();
    case 'cam':return toggleCam();
    case 'calleave':return leave();
    case 'attach':return $('#mf').click();
    case 'dropfile':clearFile();return paint();
    case 'pickavatar':return $('#af').click();
    case 'copy':{
      const url=linkOf(SP.sp);
      try{await navigator.clipboard.writeText(url);toast('Ссылка скопирована')}
      catch(e){toast(url)}
      return;
    }
    case 'panel':SP.panel=true;return paint();
    case 'closepanel':SP.panel=false;return paint();
    case 'addm':{
      const u=($('#addu').value||'').trim();if(!u)return toast('Введите логин');
      const name=await val(sb.rpc('space_add_member',{p_space:SP.sp.id,p_username:u}));
      toast('Добавлен @'+name);await reloadMembers();return paint();
    }
    case 'rmm':{
      if(!confirm('Удалить участника из мессенджера?'))return;
      await val(sb.rpc('space_remove_member',{p_space:SP.sp.id,p_user:id}));
      await reloadMembers();return paint();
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
  if(el.dataset.a==='noop')return;
  if(el.dataset.a==='call'&&CALL.on)return;
  try{await act(el.dataset.a,el)}catch(err){toast(ru(err))}
});
document.addEventListener('change',async e=>{
  const f=e.target.files&&e.target.files[0];if(!f)return;
  try{
    if(e.target.id==='mf'){
      if(!/^image\//.test(f.type))throw new Error('Можно прикрепить только картинку');
      if(f.size>MAX_IMG)throw new Error('Картинка больше 5 МБ');
      clearFile();SP.file=f;SP.previewURL=URL.createObjectURL(f);
      e.target.value='';return paint();
    }
    if(e.target.id==='af'){
      const path=await uploadImage(f,'avatar');
      await val(sb.rpc('set_space_avatar',{p_space:SP.sp.id,p_path:path}));
      SP.sp.avatar_path=path;await signPaths();
      toast('Картинка мессенджера обновлена');
      e.target.value='';return paint();
    }
  }catch(err){toast(ru(err))}
});
document.addEventListener('input',e=>{if(e.target.id==='mt')SP.draft=e.target.value});
document.addEventListener('keydown',e=>{
  if(e.target.id==='mt'&&e.key==='Enter'&&!e.shiftKey&&!/Android|iPhone/i.test(navigator.userAgent)){
    e.preventDefault();sendMsg().catch(err=>toast(ru(err)));
  }
  if(e.key==='Escape'&&SP.panel){SP.panel=false;paint()}
});

/* ---------- реальное время (RLS отдаёт события только участникам) ---------- */
async function refreshAll(){
  const st=await loadAll();
  if(st!=='ok')return showState(st);
  paint();
}
function startRT(){
  sb.channel('space-live')
    .on('postgres_changes',{event:'*',schema:'public',table:'space_messages'},()=>{
      reloadMsgs();
    })
    .on('postgres_changes',{event:'*',schema:'public',table:'space_members'},()=>{refreshAll().catch(()=>{})})
    .on('postgres_changes',{event:'*',schema:'public',table:'spaces'},()=>{refreshAll().catch(()=>{})})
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
