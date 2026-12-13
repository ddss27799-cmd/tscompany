/* Quik Authenticator: курьер (владелец или админ Quik) сканирует QR товара и вводит код покупателя.
   Отдельная сессия (не мешает входу в Quik). */
const AUTH=supabase.createClient(SUPA_URL,SUPA_KEY,{auth:{storageKey:'quik-authenticator',persistSession:true,autoRefreshToken:true}});
const A={me:null,qrTok:'',order:null,stream:null,raf:null,timer:null,msg:''};
const brand=`<div class="aheader"><div class="alogo">${qIcon('auth',44)}</div><div><div class="atitle">Quik Authenticator</div><div class="sub">Подтверждение выдачи заказа</div></div></div>`;

function setApp(h){$('#app').innerHTML=`<div class="page-wrap"><div class="page apage">${brand}${h}</div></div>`}

/* ---------- вход: аккаунт владельца или админа ---------- */
function loginHTML(){
  return `<div class="ev"><h3>Войдите в аккаунт владельца</h3>
    <p class="hint" style="text-align:left;padding:0 0 10px">Можно войти в любой аккаунт владельца или админа Quik. Эта сессия отдельная и не мешает вашему обычному входу.</p>
    <label class="lbl">Логин<input id="al" class="field-i" autocomplete="username" maxlength="20"></label>
    <label class="lbl">Пароль<input id="ap" class="field-i" type="password" autocomplete="current-password"></label>
    <div style="height:8px"></div><button class="btn" data-a="login">Войти</button></div>`;
}
async function checkRole(uid){
  const p=await val(AUTH.from('profiles').select('username,role').eq('id',uid).maybeSingle());
  if(!p||!['owner','main_owner','creator','admin'].includes(p.role))return null;
  return p;
}

/* ---------- сканирование ---------- */
function scanHTML(){
  return `<div class="ev"><h3>Сканирование QR</h3>
    <div class="scanbox"><video id="av" playsinline muted></video><canvas id="ac" hidden></canvas><div class="frame"></div></div>
    <p class="hint" style="text-align:left;padding:8px 0">Наведите камеру на QR товара. Если камеры нет, вставьте ссылку из QR.</p>
    <label class="lbl">Ссылка из QR<input id="alink" class="field-i" placeholder="…/marketplace.html?qr=…"></label>
    <div class="foot" style="margin-top:8px"><button class="sm-b" data-a="useLink">Проверить ссылку</button><span class="sp"></span><button class="sm-g" data-a="logout" style="color:#ff6b8a">Выйти</button></div></div>`;
}
function tokenFromText(t){
  const s=String(t||'').trim();
  const m=s.match(/[?&]qr=([0-9a-f]{64})/i);
  if(m)return m[1].toLowerCase();
  return /^[0-9a-f]{64}$/i.test(s)?s.toLowerCase():'';
}
async function startCamera(){
  if(A.stream)return;
  const v=$('#av');if(!v)return;
  try{
    A.stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'environment'},audio:false});
    v.srcObject=A.stream;await v.play();
  }catch(e){A.msg='Камера недоступна. Вставьте ссылку из QR вручную.';return}
  const detector=('BarcodeDetector' in window)?new BarcodeDetector({formats:['qr_code']}):null;
  const c=$('#ac'),ctx=c.getContext('2d',{willReadFrequently:true});
  const loop=async()=>{
    if(!A.stream||A.qrTok)return;
    try{
      if(v.readyState>=2){
        let text='';
        if(detector){const r=await detector.detect(v);if(r.length)text=r[0].rawValue}
        else{
          c.width=v.videoWidth;c.height=v.videoHeight;ctx.drawImage(v,0,0);
          const img=ctx.getImageData(0,0,c.width,c.height);
          const code=typeof jsQR==='function'?jsQR(img.data,c.width,c.height):null;
          if(code)text=code.data;
        }
        const tok=tokenFromText(text);
        if(tok){stopCamera();return openOrder(tok)}
      }
    }catch(e){}
    A.raf=setTimeout(loop,350);
  };
  loop();
}
function stopCamera(){
  if(A.raf)clearTimeout(A.raf);A.raf=null;
  if(A.stream){A.stream.getTracks().forEach(t=>t.stop());A.stream=null}
}

/* ---------- заказ и подтверждение выдачи ---------- */
async function openOrder(tok){
  A.qrTok=tok;A.msg='';
  try{
    // если заказ ещё в пути — курьер отмечает приезд, как при открытии QR
    await val(AUTH.rpc('mark_arrived',{p_token:tok})).catch(()=>{});
    const rows=await val(AUTH.rpc('courier_order_info',{p_token:tok}));
    A.order=rows&&rows[0]||null;
  }catch(e){A.msg=ru(e);A.order=null}
  renderOrder();
}
const STATUS_RU={ordered:'оформлен',shipping:'в пути',arrived:'приехал',handed:'выдан',completed:'закрыт',cancelled:'отменён'};
function renderOrder(){
  if(!A.order){
    setApp(`<div class="ev"><h3>QR не найден</h3><p class="sub" style="margin:8px 0">${esc(A.msg||'Проверьте ссылку и попробуйте снова.')}</p>
      <div class="foot"><button class="sm-b" data-a="rescan">Сканировать снова</button></div></div>`+scanHTML());
    startCamera();return;
  }
  const o=A.order,done=o.status==='handed'||o.status==='completed';
  setApp(`<div class="ev"><h3>${esc(o.title)}</h3>
    <div class="when">${esc(o.price_text||'')} · покупатель @${esc(o.buyer)} · продавец @${esc(o.seller)}</div>
    <div class="sub" style="margin:8px 0">Статус: <b>${STATUS_RU[o.status]||o.status}</b></div>
    ${done?`<p class="sub">Выдача уже подтверждена. Дальше продавец отмечает «Получено» в маркетплейсе.</p>
      <div class="foot"><button class="sm-b" data-a="rescan">Следующий QR</button></div>`
    :`<label class="lbl">Код получения от покупателя<input id="acode" class="field-i" maxlength="9" placeholder="XXXX-XXXX" style="text-transform:uppercase;letter-spacing:2px;font-size:20px;text-align:center"></label>
      <div style="height:8px"></div><button class="btn" data-a="confirm">Подтвердить выдачу</button>
      <div class="foot" style="margin-top:8px"><button class="sm-g" data-a="rescan">Другой QR</button></div>`}
    ${A.msg?`<p class="hint" style="text-align:left;padding:8px 0 0;color:#ff8fa3">${esc(A.msg)}</p>`:''}
    </div>`);
}
async function confirmHandover(){
  const code=($('#acode')?.value||'').trim();
  if(code.length<8)return toast('Введите код покупателя');
  const res=await val(AUTH.rpc('confirm_handover',{p_token:A.qrTok,p_code:code}));
  if(res==='handed'){
    toast('Выдача подтверждена ✓');
    A.order.status='handed';A.msg='';
    return renderOrder();
  }
  A.msg='Неверный код получения. Попросите покупателя проверить его.';
  renderOrder();
}

/* ---------- действия ---------- */
document.addEventListener('click',async e=>{
  const el=e.target.closest('[data-a]');if(!el)return;
  const a=el.dataset.a;
  try{
    if(a==='login'){
      const u=($('#al').value||'').trim(),p=$('#ap').value||'';
      if(!u||!p)return toast('Введите логин и пароль');
      const{error}=await AUTH.auth.signInWithPassword({email:emailOf(u),password:p});
      if(error)throw error;
      return start();
    }
    if(a==='logout'){stopCamera();await AUTH.auth.signOut();return start()}
    if(a==='rescan'){A.qrTok='';A.order=null;A.msg='';stopCamera();renderScan();return}
    if(a==='useLink'){
      const tok=tokenFromText($('#alink').value);
      if(!tok)return toast('Не нашли QR-код в ссылке');
      return openOrder(tok);
    }
    if(a==='confirm')return confirmHandover();
  }catch(err){toast(ru(err))}
});

function renderScan(){
  setApp(scanHTML());
  startCamera();
}

async function start(){
  stopCamera();
  const{data:{session}}=await AUTH.auth.getSession();
  if(!session){setApp(loginHTML());return}
  const p=await checkRole(session.user.id);
  if(!p){
    setApp(`<div class="ev"><h3>Нет доступа</h3><p class="sub" style="margin:8px 0">Authenticator доступен только владельцу и админу Quik.</p>
      <div class="foot"><button class="sm-g" data-a="logout">Войти в другой аккаунт</button></div></div>`);
    return;
  }
  A.me=p;
  // ссылка с ?qr= (из QR на товаре): сразу открываем заказ
  const qr=tokenFromText(new URLSearchParams(location.search).get('qr')||location.href);
  if(qr&&!A.qrTok)return openOrder(qr);
  renderScan();
}
start().catch(e=>toast(ru(e)));
