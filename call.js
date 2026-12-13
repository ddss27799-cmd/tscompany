/* Звонки в мессенджере: WebRTC mesh (до 8 участников). Сигналы и список участников — через защищённые таблицы Supabase. */
const RTC_CFG={iceServers:[{urls:'stun:stun.l.google.com:19302'}]};
const CALL={on:false,spaceId:null,me:null,token:null,local:null,peers:new Map(),
  micOn:true,camOn:true,count:0,sig:null,room:null,timers:[],watching:false,box:null};

/* ---------- интерфейс звонка ---------- */
function mountBox(){
  if(CALL.box)return;
  const b=document.createElement('div');
  b.id='callbox';
  b.innerHTML=`<div class="tiles" id="tiles"></div>
    <div class="ctl">
      <button id="cmic" data-a="mic" title="Микрофон">🎤</button>
      <button id="ccam" data-a="cam" title="Камера">📷</button>
      <button class="end" data-a="calleave" title="Выйти из звонка">📞</button>
    </div>`;
  document.body.appendChild(b);
  CALL.box=b;
  paintCtl();
}
function unmountBox(){if(CALL.box){CALL.box.remove();CALL.box=null}}
function paintCtl(){
  const m=$('#cmic'),c=$('#ccam');
  if(m){m.textContent=CALL.micOn?'🎤':'🔇';m.classList.toggle('off',!CALL.micOn)}
  if(c){c.textContent=CALL.camOn?'📷':'🚫';c.classList.toggle('off',!CALL.camOn)}
}
function tileEl(id){return CALL.box&&CALL.box.querySelector('#t-'+id)}
function addTile(id,name,stream,isMe){
  if(!CALL.box||tileEl(id))return;
  const t=document.createElement('div');
  t.className='tile';t.id='t-'+id;
  t.innerHTML=`<video autoplay playsinline ${isMe?'muted':''}></video><span class="tn">${esc(name)}${isMe?' (вы)':''}</span>`;
  t.querySelector('video').srcObject=stream;
  $('#tiles').appendChild(t);
}
function dropTile(id){const t=tileEl(id);if(t)t.remove()}
function paintBadge(){
  const b=$('#callbadge');
  if(b)b.textContent=CALL.count?`${CALL.count}`:'';
  const s=$('#callslot');if(s)s.innerHTML=bannerHTML();
}
function bannerHTML(){
  if(CALL.on||!CALL.count)return'';
  return `<div class="callbar"><span class="pulse"></span><div class="meta"><b>Идёт звонок</b><div class="sub">участников: ${CALL.count}</div></div><button class="sm-b" data-a="call">Присоединиться</button></div>`;
}

/* ---------- участники ---------- */
async function fetchParticipants(){
  const since=new Date(Date.now()-90000).toISOString();
  return (await val(sb.from('call_participants')
    .select('user_id,profile:profiles!user_id(username,display_name)')
    .eq('space_id',CALL.spaceId).gte('last_seen',since)))||[];
}
async function countWatch(){
  if(!SP.sp)return;
  const rows=await fetchParticipants().catch(()=>[]);
  const prev=CALL.count;
  CALL.count=rows.length;
  paintBadge();
  if(!CALL.on&&prev===0&&CALL.count>0)toast('📞 В звонке мессенджера уже есть участники');
}
async function syncParts(){
  if(!CALL.on)return;
  const rows=await fetchParticipants();
  const ids=new Set(rows.map(r=>r.user_id));
  CALL.count=rows.length;paintBadge();
  for(const id of [...CALL.peers.keys()]) if(!ids.has(id))dropPeer(id);
  for(const r of rows){
    if(r.user_id===CALL.me||CALL.peers.has(r.user_id))continue;
    const name=nameOf(r.profile)||'Участник';
    const peer=ensurePeer(r.user_id,name);
    // соединение начинает участник с меньшим id, второй ждёт предложение: так не будет встречных предложений
    if(CALL.me<r.user_id)makeOffer(r.user_id,peer);
  }
}

/* ---------- WebRTC ---------- */
function ensurePeer(id,name){
  if(CALL.peers.has(id))return CALL.peers.get(id);
  const pc=new RTCPeerConnection(RTC_CFG);
  const stream=new MediaStream();
  const peer={pc,name,stream,pending:[],remoteSet:false};
  CALL.peers.set(id,peer);
  CALL.local.getTracks().forEach(t=>pc.addTrack(t,CALL.local));
  pc.ontrack=e=>{
    (e.streams[0]?e.streams[0].getTracks():[e.track]).forEach(t=>{if(!stream.getTracks().includes(t))stream.addTrack(t)});
    const v=tileEl(id)?.querySelector('video');if(v&&v.srcObject!==stream)v.srcObject=stream;
  };
  pc.onicecandidate=e=>{if(e.candidate)sendSig(id,'ice',e.candidate.toJSON())};
  pc.onconnectionstatechange=()=>{if(pc.connectionState==='failed')toast(`Связь с ${name} не установлена. Возможно, сеть блокирует прямые соединения`)};
  addTile(id,name,stream,false);
  return peer;
}
function dropPeer(id){
  const p=CALL.peers.get(id);
  if(p){p.pc.close();CALL.peers.delete(id)}
  dropTile(id);
}
async function makeOffer(id,peer){
  const o=await peer.pc.createOffer();
  await peer.pc.setLocalDescription(o);
  sendSig(id,'offer',peer.pc.localDescription.toJSON());
}
async function flushPending(peer){
  for(const c of peer.pending)await peer.pc.addIceCandidate(c).catch(()=>{});
  peer.pending=[];
}
async function onSignal(r){
  if(!CALL.on||r.space_id!==CALL.spaceId||r.to_id!==CALL.me)return;
  const peer=ensurePeer(r.from_id,'Участник');
  try{
    if(r.kind==='offer'){
      await peer.pc.setRemoteDescription(r.payload);peer.remoteSet=true;
      const a=await peer.pc.createAnswer();
      await peer.pc.setLocalDescription(a);
      sendSig(r.from_id,'answer',peer.pc.localDescription.toJSON());
      await flushPending(peer);
    }else if(r.kind==='answer'){
      await peer.pc.setRemoteDescription(r.payload);peer.remoteSet=true;
      await flushPending(peer);
    }else if(r.kind==='ice'){
      const c=new RTCIceCandidate(r.payload);
      if(peer.remoteSet)await peer.pc.addIceCandidate(c).catch(()=>{});
      else peer.pending.push(c);
    }
  }catch(e){console.warn('signal',e)}
}
function sendSig(to,kind,payload){
  sb.from('call_signals').insert({space_id:CALL.spaceId,from_id:CALL.me,to_id:to,kind,payload}).then(()=>{}).catch(()=>{});
}

/* ---------- пульс и наблюдение за звонком ---------- */
async function heartbeat(){
  if(!CALL.on)return;
  await sb.from('call_participants').update({last_seen:new Date().toISOString()})
    .eq('space_id',CALL.spaceId).eq('user_id',CALL.me);
}
function watch(){
  if(CALL.watching||!SP.sp)return;
  CALL.watching=true;
  CALL.room=sb.channel('callroom-'+SP.sp.id)
    .on('postgres_changes',{event:'INSERT',schema:'public',table:'call_participants',filter:`space_id=eq.${SP.sp.id}`},()=>{
      if(CALL.on)syncParts().catch(()=>{});else countWatch();
    })
    .subscribe();
  CALL.timers.push(setInterval(()=>{countWatch();if(CALL.on){heartbeat();syncParts().catch(()=>{})}},60000));
  countWatch();
}
function afterPaint(){paintBadge();if(CALL.on)paintCtl()}

/* ---------- вход и выход ---------- */
async function join(){
  if(CALL.on||!SP.member)return;
  try{
    try{
      CALL.local=await navigator.mediaDevices.getUserMedia({audio:true,video:{width:{ideal:640},height:{ideal:480}}});
    }catch(e){
      CALL.local=await navigator.mediaDevices.getUserMedia({audio:true,video:false});
      CALL.camOn=false;
    }
  }catch(e){return toast('Нет доступа к микрофону. Разрешите его в настройках браузера')}
  const{data:{session}}=await sb.auth.getSession();
  CALL.token=session?.access_token||null;
  CALL.on=true;CALL.spaceId=SP.sp.id;CALL.me=SP.me.id;
  CALL.micOn=true;
  mountBox();
  addTile(CALL.me,SP.me.display_name||SP.me.username,CALL.local,true);
  const{error}=await sb.from('call_participants').upsert(
    {space_id:CALL.spaceId,user_id:CALL.me,last_seen:new Date().toISOString()},{onConflict:'space_id,user_id'});
  if(error){leave(true);return toast(error.message?.includes('row-level')?'Звонок заполнен (максимум 8)':ru(error))}
  CALL.sig=sb.channel('sig-'+CALL.me)
    .on('postgres_changes',{event:'INSERT',schema:'public',table:'call_signals',filter:`to_id=eq.${CALL.me}`},e=>{onSignal(e.new)})
    .subscribe();
  CALL.timers.push(setInterval(()=>{heartbeat();syncParts().catch(()=>{})},30000));
  window.addEventListener('pagehide',unloadLeave);
  await syncParts();
  paintCtl();
}
function unloadLeave(){
  if(!CALL.on||!CALL.token)return;
  fetch(`${SUPA_URL}/rest/v1/call_participants?space_id=eq.${CALL.spaceId}&user_id=eq.${CALL.me}`,
    {method:'DELETE',keepalive:true,headers:{apikey:SUPA_KEY,Authorization:'Bearer '+CALL.token}});
}
async function leave(silent){
  if(!CALL.on)return;
  CALL.on=false;
  CALL.timers.forEach(clearInterval);CALL.timers=[];
  window.removeEventListener('pagehide',unloadLeave);
  CALL.peers.forEach(p=>p.pc.close());CALL.peers.clear();
  if(CALL.local)CALL.local.getTracks().forEach(t=>t.stop());
  CALL.local=null;
  if(CALL.sig){sb.removeChannel(CALL.sig);CALL.sig=null}
  unmountBox();
  try{await sb.from('call_participants').delete().eq('space_id',CALL.spaceId).eq('user_id',CALL.me)}catch(e){}
  if(!silent)toast('Вы вышли из звонка');
  countWatch();
}
function toggleMic(){
  if(!CALL.local)return;
  CALL.micOn=!CALL.micOn;
  CALL.local.getAudioTracks().forEach(t=>t.enabled=CALL.micOn);
  paintCtl();
}
function toggleCam(){
  if(!CALL.local)return;
  const vt=CALL.local.getVideoTracks();
  if(!vt.length)return toast('Камера недоступна');
  CALL.camOn=!CALL.camOn;
  vt.forEach(t=>t.enabled=CALL.camOn);
  paintCtl();
}
