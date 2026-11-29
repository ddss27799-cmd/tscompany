/* Войти через Quik для сторонних сайтов: пользователь подтверждает вход, сайт получает одноразовый код */
const Q=new URLSearchParams(location.search);
const CID=(Q.get('c')||'').trim(), ST=Q.get('s')||'';
const show=h=>{$('#app').innerHTML=h};
const card=(title,text,btns)=>`<div class="authwrap"><div class="card2"><div style="width:76px;margin:0 auto 8px">${MARK('cn')}</div><div class="logoS" style="font-size:28px">${title}</div><p class="sub2">${text}</p>${btns||''}</div></div>`;
let APP=null;

async function init(){
  if(!/^[0-9a-f-]{36}$/i.test(CID))
    return show(card('Неверная ссылка','Ссылка не содержит приложения. Откройте вход со страницы сайта.','<a class="btn" href="index.html">В Quik</a>'));
  const{data:{session}}=await sb.auth.getSession();
  if(!session){
    const next='connect.html?c='+encodeURIComponent(CID)+(ST?'&s='+encodeURIComponent(ST):'');
    return location.replace('index.html?next='+encodeURIComponent(next));
  }
  const rows=await val(sb.rpc('quik_app_info',{p_client:CID})).catch(()=>null);
  if(!rows||!rows.length)
    return show(card('Приложение не найдено','Ссылка устарела или приложение удалено.','<a class="btn" href="index.html">В Quik</a>'));
  APP=rows[0];
  show(card('Войти через Quik',
    `<b>${esc(APP.name)}</b> хочет узнать ваш логин и имя в Quik. Пароль Quik сайту не передаётся.`,
    `<div class="row2" style="margin-top:16px"><button class="btn g" style="flex:1" data-a="deny">Отказаться</button><button class="btn" style="flex:1" data-a="allow">Разрешить</button></div>`));
}

/* возврат на адрес, который зарегистрировал сайт (только он, без открытых редиректов) */
function back(params){
  const u=new URL(APP.redirect_uri);
  Object.entries(params).forEach(([k,v])=>{if(v)u.searchParams.set(k,v)});
  if(ST)u.searchParams.set('state',ST);
  location.href=u.toString();
}

document.addEventListener('click',async e=>{
  const el=e.target.closest('[data-a]');if(!el||!APP)return;
  try{
    if(el.dataset.a==='deny')return back({error:'access_denied'});
    if(el.dataset.a==='allow'){
      const code=await val(sb.rpc('approve_quik_login',{p_client:CID}));
      return back({code});
    }
  }catch(err){toast(ru(err))}
});

init().catch(e=>toast(ru(e)));
