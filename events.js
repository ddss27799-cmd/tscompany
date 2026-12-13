/* События: владелец публикует, пользователи записываются через аккаунт Quik */
const E={me:null,owner:false,events:[],counts:{},mine:new Set()};

async function load(){
  const{data:{session}}=await sb.auth.getSession();
  E.me=null;
  if(session){E.me=(await sb.from('profiles').select('id,username,role').eq('id',session.user.id).maybeSingle()).data||null}
  E.owner=isTopRole(E.me?.role);
  E.events=(await val(sb.from('events').select('id,title,body,starts_at').order('starts_at',{ascending:true})))||[];
  const signs=(await val(sb.from('event_signups').select('event_id,user_id')))||[];
  E.counts={};E.mine=new Set();
  signs.forEach(s=>{E.counts[s.event_id]=(E.counts[s.event_id]||0)+1;if(E.me&&s.user_id===E.me.id)E.mine.add(s.event_id)});
}

function formHTML(){
  if(!E.owner)return'';
  return`<div class="ev"><h3>Новое событие</h3>
    <label class="lbl">Название<input id="evt" class="field-i" maxlength="120" placeholder="Например: Турнир по динозаврикам"></label>
    <label class="lbl">Описание<textarea id="evb" class="field-i" rows="3" maxlength="2000" placeholder="Что будет, какие призы"></textarea></label>
    <label class="lbl">Когда<input id="evd" class="field-i" type="datetime-local"></label>
    <div style="height:8px"></div><button class="btn" data-a="mkev">Опубликовать</button></div>`;
}
function eventHTML(ev){
  const joined=E.mine.has(ev.id);
  const when=new Date(ev.starts_at).toLocaleString('ru',{day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'});
  let action;
  if(!E.me)action=`<a class="sm-b" href="${quikLoginHref('events')}" style="text-decoration:none">Войти через Quik, чтобы записаться</a> <a class="sm-g" href="${passLoginHref()}" style="text-decoration:none">Логин и пароль</a>`;
  else if(joined)action=`<button class="sm-g" data-a="leave" data-id="${ev.id}">✓ Вы записаны · отменить</button>`;
  else action=`<button class="sm-b" data-a="join" data-id="${ev.id}">Записаться</button>`;
  const del=E.owner?`<button class="sm-g" data-a="delev" data-id="${ev.id}" style="color:#ff6b8a">🗑</button>`:'';
  return`<div class="ev"><h3>${esc(ev.title)}</h3><div class="when">📅 ${esc(when)} · участников: ${E.counts[ev.id]||0}</div>${ev.body?`<div class="txt">${esc(ev.body)}</div>`:''}<div class="foot">${action}<span class="sp"></span>${del}</div></div>`;
}
function paint(){
  const list=E.events.map(eventHTML).join('')||'<div class="hint">Событий пока нет</div>';
  $('#app').innerHTML=`<div class="page-wrap"><header class="topbar"><a class="ib" href="index.html" title="В чаты">‹</a><div class="brand">${qBrand('events')}События</div><div class="sp"></div>${E.me?`<span class="sub">@${esc(E.me.username)}</span>`:''}</header>
  <div class="page">${formHTML()}${list}</div></div>`;
}

document.addEventListener('click',async e=>{
  const el=e.target.closest('[data-a]');if(!el)return;
  const a=el.dataset.a,id=el.dataset.id;
  try{
    if(a==='mkev'){
      const title=($('#evt').value||'').trim();
      const body=($('#evb').value||'').trim();
      const when=$('#evd').value;
      if(!title)return toast('Укажите название');
      if(!when)return toast('Укажите дату и время');
      const{error}=await sb.from('events').insert({title,body,starts_at:new Date(when).toISOString(),created_by:E.me.id});
      if(error)throw error;
      toast('Событие опубликовано');
    }else if(a==='join'){
      const{error}=await sb.from('event_signups').insert({event_id:id,user_id:E.me.id});
      if(error)throw error;
      toast('Вы записаны');
    }else if(a==='leave'){
      const{error}=await sb.from('event_signups').delete().eq('event_id',id).eq('user_id',E.me.id);
      if(error)throw error;
    }else if(a==='delev'){
      if(!confirm('Удалить событие?'))return;
      const{error}=await sb.from('events').delete().eq('id',id);
      if(error)throw error;
    }else return;
    await load();paint();
  }catch(err){toast(ru(err))}
});

const evReload=debounce(()=>load().then(paint).catch(()=>{}),400);
sb.channel('events-live').on('postgres_changes',{event:'*',schema:'public',table:'event_signups'},evReload).on('postgres_changes',{event:'*',schema:'public',table:'events'},evReload).subscribe();

load().then(paint).catch(e=>toast(ru(e)));
