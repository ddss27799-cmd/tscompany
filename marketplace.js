/* Маркетплейс Quik: товары, заказы, QR для курьера. Оплата происходит вне Quik — при встрече. */
const M={me:null,isOwner:false,tab:'shop',listings:[],buy:[],sales:[],mine:[],events:[],modal:null,payload:null,seen:null};
const ICONS=['📦','👕','📱','🎧','📚','🧸','🎮','⌚','🪴','🧁','🎨','🛴'];
const STATUS={
  ordered:'Оформлен · ждём отправки',
  shipping:'В пути',
  arrived:'Приехал · встречайтесь с продавцом',
  handed:'Выдан · договоритесь об оплате',
  completed:'Закрыт',
  cancelled:'Отменён',
};

/* ---------- данные ---------- */
async function loadAll(){
  const uid=M.me.id;
  const[l,b,s,m,e]=await Promise.all([
    sb.from('market_listings').select('id,title,description,price_text,icon,status,seller_id,seller:profiles!seller_id(username)').order('created_at',{ascending:false}).limit(200),
    sb.from('market_orders').select('id,title,price_text,status,created_at,seller:profiles!seller_id(username)').eq('buyer_id',uid).order('created_at',{ascending:false}).limit(100),
    sb.from('market_orders').select('id,title,price_text,status,created_at,buyer:profiles!buyer_id(username)').eq('seller_id',uid).order('created_at',{ascending:false}).limit(100),
    sb.from('market_listings').select('id,title,price_text,icon,status').eq('seller_id',uid).order('created_at',{ascending:false}),
    sb.from('market_events').select('id,text,created_at').eq('user_id',uid).order('created_at',{ascending:false}).limit(20),
  ]);
  [l,b,s,m,e].forEach(x=>{if(x.error)throw x.error});
  M.listings=(l.data||[]).filter(x=>x.status==='active'||x.status==='reserved');
  M.buy=b.data||[];M.sales=s.data||[];M.mine=m.data||[];M.events=e.data||[];
  if(M.seen===null)M.seen=new Set(M.events.map(x=>x.id));
  else M.events.filter(x=>!M.seen.has(x.id)).forEach(x=>{M.seen.add(x.id);toast('🛒 '+x.text)});
}
const reloadM=debounce(()=>{loadAll().then(paint).catch(()=>{})},400);

/* ---------- разметка ---------- */
function tabsHTML(){
  const t=[['shop','Витрина'],['buy','Покупки'],['sales','Продажи'],['mine','Мои товары']];
  return `<div class="seg mtabs">${t.map(([k,v])=>`<button class="${M.tab===k?'on':''}" data-a="tab" data-v="${k}">${v}</button>`).join('')}</div>`;
}
function eventsHTML(){
  if(!M.events.length)return'';
  return `<div class="sec" style="padding-left:0">Уведомления</div>${M.events.slice(0,5).map(e=>`<div class="log">${tm(e.created_at)} · ${esc(e.text)}</div>`).join('')}`;
}
function shopHTML(){
  if(!M.listings.length)return'<div class="hint">Товаров пока нет. Выставьте первый во вкладке «Мои товары».</div>';
  return `<div class="mgrid">${M.listings.map(l=>{
    const mine=l.seller_id===M.me.id;
    const canBuy=!mine||M.isOwner;
    const btn=l.status==='reserved'?'<span class="sub">Заказан</span>':canBuy?`<button class="sm-b" data-a="order" data-id="${l.id}">${mine?'Купить свой':'Оформить'}</button>`:'<span class="sub">Ваш товар</span>';
    return `<div class="mcard"><div class="mi">${esc(l.icon)}</div><div class="mt">${esc(l.title)}</div>
      <div class="mp">${esc(l.price_text||'Цену уточняйте у продавца')}</div>
      ${l.description?`<p class="md">${esc(l.description)}</p>`:''}
      <div class="foot"><span class="sub">@${esc(l.seller?.username||'?')}</span><span class="sp"></span>${btn}</div></div>`;
  }).join('')}</div>`;
}
function buyHTML(){
  if(!M.buy.length)return'<div class="hint">Вы ещё ничего не оформили</div>';
  return M.buy.map(o=>{
    const act=[];
    if(o.status==='ordered')act.push(`<button class="sm-g" data-a="cancel" data-id="${o.id}" style="color:#ff6b8a">Отменить</button>`);
    if(['ordered','shipping','arrived'].includes(o.status))act.push(`<button class="sm-g" data-a="regen" data-id="${o.id}">Новый код</button>`);
    return `<div class="ev"><h3>${esc(o.title)}</h3><div class="when">${esc(o.price_text||'')} · продавец @${esc(o.seller?.username||'?')}</div>
      <div class="sub" style="margin:6px 0">${STATUS[o.status]||o.status}</div>
      ${act.length?`<div class="foot">${act.join('')}</div>`:''}</div>`;
  }).join('');
}
function salesHTML(){
  if(!M.sales.length)return'<div class="hint">Заказов пока нет</div>';
  return M.sales.map(o=>{
    let act='';
    if(o.status==='ordered')act=`<button class="sm-b" data-a="ship" data-id="${o.id}">В пути · получить QR</button>`;
    if(o.status==='shipping'||o.status==='arrived')act=`<button class="sm-g" data-a="reqr" data-id="${o.id}">Новый QR</button>`;
    if(o.status==='handed')act=`<button class="sm-b" data-a="complete" data-id="${o.id}">Получено</button>`;
    return `<div class="ev"><h3>${esc(o.title)}</h3><div class="when">${esc(o.price_text||'')} · покупатель @${esc(o.buyer?.username||'?')}</div>
      <div class="sub" style="margin:6px 0">${STATUS[o.status]||o.status}</div>
      ${act?`<div class="foot">${act}</div>`:''}</div>`;
  }).join('');
}
function mineHTML(){
  const form=`<div class="ev"><h3>Выставить товар</h3>
    <input id="mt_title" class="field-i" maxlength="80" placeholder="Название">
    <textarea id="mt_desc" class="field-i" rows="3" maxlength="1000" placeholder="Описание, состояние, как встретиться" style="margin-top:8px;resize:vertical"></textarea>
    <input id="mt_price" class="field-i" maxlength="40" placeholder="Цена текстом, например 1500 ₽" style="margin-top:8px">
    <div class="icons" style="margin-top:8px">${ICONS.map((i,k)=>`<label class="ico"><input type="radio" name="mt_icon" value="${i}" ${k===0?'checked':''}><span>${i}</span></label>`).join('')}</div>
    <div class="foot" style="margin-top:10px"><span class="sp"></span><button class="btn" data-a="create" style="max-width:220px">Выставить</button></div></div>`;
  const rows=M.mine.map(l=>`<div class="urow"><div class="meta"><div class="nm">${esc(l.icon)} ${esc(l.title)}</div><div class="sub">${esc(l.price_text||'')} · ${l.status==='hidden'?'скрыт':l.status==='sold'?'продан':l.status==='reserved'?'заказан':'в продаже'}</div></div>
    ${l.status==='active'||l.status==='hidden'?`<button class="sm-g" data-a="toggle" data-id="${l.id}" data-v="${l.status==='active'?'hidden':'active'}">${l.status==='active'?'Скрыть':'Показать'}</button>`:''}</div>`).join('');
  return form+(rows?`<div class="sec" style="padding-left:0">Мои товары</div>${rows}`:'');
}
function modalHTML(){
  if(!M.modal)return'';
  if(M.modal==='code')return `<div class="mbg" data-a="closebg"><div class="modal"><div class="mh"><span>Код получения</span><button class="ib" data-a="closemodal">✕</button></div>
    <p class="hint" style="text-align:left;padding:0 0 10px">Назовите его продавцу или курьеру при встрече. Код показывается один раз. Потеряете — получите новый во вкладке «Покупки».</p>
    <div class="secret" style="font-size:24px;text-align:center;letter-spacing:3px">${esc(M.payload)}</div>
    <div class="foot" style="margin-top:12px"><button class="sm-b" data-a="copytext" data-v="${esc(M.payload)}">Скопировать</button><span class="sp"></span><button class="sm-g" data-a="closemodal">Готово</button></div></div></div>`;
  if(M.modal==='qr'){
    const link=`${siteBase()}marketplace.html?qr=${M.payload}`;
    return `<div class="mbg" data-a="closebg"><div class="modal"><div class="mh"><span>QR для товара</span><button class="ib" data-a="closemodal">✕</button></div>
      <p class="hint" style="text-align:left;padding:0 0 10px">Прикрепите этот QR на товар. Курьер откроет его, а затем подтвердит выдачу в Quik Authenticator. Токен показывается один раз.</p>
      <div class="qrbox">${qrSVG(link)}</div>
      <div class="secret" style="margin-top:10px;word-break:break-all;font-size:12px">${esc(link)}</div>
      <div class="foot" style="margin-top:10px"><button class="sm-b" data-a="copytext" data-v="${esc(link)}">Скопировать ссылку</button><span class="sp"></span><button class="sm-g" data-a="closemodal">Готово</button></div></div></div>`;
  }
  return '';
}
function qrSVG(text){
  try{const q=qrcode(0,'M');q.addData(text);q.make();return q.createSvgTag({cellSize:6,margin:2,scalable:true})}
  catch(e){return `<div class="hint">QR не построился. Скопируйте ссылку ниже.</div>`}
}
function paint(){
  const body={shop:shopHTML,buy:buyHTML,sales:salesHTML,mine:mineHTML}[M.tab]();
  $('#app').innerHTML=`<div class="page-wrap"><header class="topbar"><a class="ib" href="index.html" title="В чаты">‹</a><div class="brand">${qBrand('market')}Маркетплейс</div><div class="sp"></div></header>
    <div class="page">${tabsHTML()}${eventsHTML()}${body}</div>${modalHTML()}</div>`;
}

/* ---------- QR курьера: открыли ссылку с ?qr= ---------- */
async function handleQR(tok){
  const card=document.createElement('div');
  let msg='';
  try{
    const{data:{session}}=await sb.auth.getSession();
    const prof=session?(await val(sb.from('profiles').select('role').eq('id',session.user.id).maybeSingle())):null;
    if(prof&&['owner','main_owner','creator','admin'].includes(prof.role)){
      await val(sb.rpc('mark_arrived',{p_token:tok}));
      msg='Заказ отмечен как приехавший. Продавец и покупатель уведомлены.';
    }
  }catch(e){msg=ru(e)}
  const link=`authenticator.html?qr=${encodeURIComponent(tok)}`;
  M.modal='qrin';
  M.payload={msg,link};
}

/* ---------- действия ---------- */
const fv=id=>($(`#${id}`)?.value||'').trim();
async function act(a,el){
  const id=el.dataset.id;
  switch(a){
    case 'tab':M.tab=el.dataset.v;return paint();
    case 'order':{
      const code=await val(sb.rpc('order_listing',{p_listing:id}));
      M.modal='code';M.payload=code;await loadAll();return paint();
    }
    case 'cancel':{
      if(!confirm('Отменить заказ?'))return;
      await val(sb.rpc('cancel_order',{p_order:id}));
      toast('Заказ отменён');await loadAll();return paint();
    }
    case 'regen':{
      const code=await val(sb.rpc('regen_buyer_code',{p_order:id}));
      M.modal='code';M.payload=code;return paint();
    }
    case 'ship':{
      const tok=await val(sb.rpc('seller_ship',{p_order:id}));
      M.modal='qr';M.payload=tok;await loadAll();return paint();
    }
    case 'reqr':{
      if(!confirm('Старый QR перестанет работать. Выпустить новый?'))return;
      const tok=await val(sb.rpc('seller_reissue_qr',{p_order:id}));
      M.modal='qr';M.payload=tok;return paint();
    }
    case 'complete':{
      if(!confirm('Подтвердите: оплата получена, товар у покупателя.'))return;
      await val(sb.rpc('seller_complete',{p_order:id}));
      toast('Заказ закрыт');await loadAll();return paint();
    }
    case 'create':{
      const title=fv('mt_title');
      if(title.length<2)return toast('Укажите название');
      const icon=document.querySelector('input[name="mt_icon"]:checked')?.value||'📦';
      await val(sb.rpc('create_listing',{p_title:title,p_description:fv('mt_desc'),p_price_text:fv('mt_price'),p_icon:icon}));
      toast('Товар выставлен');await loadAll();M.tab='shop';return paint();
    }
    case 'toggle':{
      await val(sb.rpc('set_listing_status',{p_listing:id,p_status:el.dataset.v}));
      await loadAll();return paint();
    }
    case 'copytext':{
      try{await navigator.clipboard.writeText(el.dataset.v);toast('Скопировано')}catch(e){toast(el.dataset.v)}
      return;
    }
    case 'closemodal':M.modal=null;M.payload=null;return paint();
  }
}
document.addEventListener('click',async e=>{
  const el=e.target.closest('[data-a]');if(!el)return;
  if(el.dataset.a==='closebg'&&e.target!==el)return;
  try{await act(el.dataset.a,el)}catch(err){toast(ru(err))}
});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&M.modal){M.modal=null;paint()}});

/* ---------- старт ---------- */
async function init(){
  const{data:{session}}=await sb.auth.getSession();
  const qr=new URLSearchParams(location.search).get('qr');
  if(!session){
    $('#app').innerHTML=loginGateHTML('market','Маркетплейс','Покупки и продажи. Войдите, чтобы продолжить.');
    return;
  }
  M.me={id:session.user.id};
  const pr=await val(sb.from('profiles').select('role').eq('id',session.user.id).maybeSingle());
  M.isOwner=isTopRole(pr?.role);
  if(qr){
    await handleQR(qr);
    const p=M.payload;
    $('#app').innerHTML=`<div class="page-wrap"><header class="topbar"><a class="ib" href="index.html">‹</a><div class="brand">QR товара</div><div class="sp"></div></header>
      <div class="page"><div class="ev"><h3>Заказ по QR</h3>
      <p class="sub" style="margin:8px 0">${esc(p.msg||'Для подтверждения выдачи откройте Quik Authenticator.')}</p>
      <div class="foot"><a class="sm-b" href="${p.link}" style="text-decoration:none">🔐 Открыть Quik Authenticator</a></div></div>
      <div style="height:10px"></div><a class="sm-g" href="marketplace.html" style="text-decoration:none;display:inline-block">К маркетплейсу</a></div></div>`;
    M.modal=null;return;
  }
  const me=await val(sb.from('profiles').select('id').eq('id',session.user.id).maybeSingle());
  if(!me){return location.replace('index.html')}
  await loadAll();paint();
  sb.channel('market-live')
    .on('postgres_changes',{event:'*',schema:'public',table:'market_events'},()=>reloadM())
    .on('postgres_changes',{event:'*',schema:'public',table:'market_orders'},()=>reloadM())
    .on('postgres_changes',{event:'*',schema:'public',table:'market_listings'},()=>reloadM())
    .subscribe();
}
init().catch(e=>toast(ru(e)));
