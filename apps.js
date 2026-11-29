/* Мои приложения: регистрация своего сайта, который входит через Quik */
const A={list:[],created:null};

function snippetButton(id){
  return `<a href="${location.origin}/connect.html?c=${id}&s=СЛУЧАЙНАЯ_СТРОКА">Войти через Quik</a>`;
}
function snippetServer(id){
  return [
    `const SUPA_URL = '${SUPA_URL}';`,
    `const SUPA_KEY = '${SUPA_KEY}';`,
    `const CLIENT_ID = '${id}';`,
    `const CLIENT_SECRET = 'ВАШ_СЕКРЕТ'; // хранить только на сервере`,
    ``,
    `// code — значение ?code= на адресе возврата. state сверяйте с тем, что сохранили при входе.`,
    `async function quikUser(code) {`,
    `  const r = await fetch(SUPA_URL + '/rest/v1/rpc/quik_verify_code', {`,
    `    method: 'POST',`,
    `    headers: { apikey: SUPA_KEY, 'Content-Type': 'application/json' },`,
    `    body: JSON.stringify({ p_client: CLIENT_ID, p_secret: CLIENT_SECRET, p_code: code }),`,
    `  });`,
    `  if (!r.ok) throw new Error('Вход не подтверждён');`,
    `  const [user] = await r.json(); // user.user_id, user.username, user.display_name, user.avatar`,
    `  return user;`,
    `}`,
  ].join('\n');
}

async function loadList(){
  A.list=(await val(sb.from('quik_apps').select('id,name,redirect_uri,created_at').order('created_at',{ascending:false})))||[];
}
function secretHTML(){
  if(!A.created)return'';
  return `<div class="ev"><h3>Секрет приложения «${esc(A.created.name)}»</h3>
    <p class="hint" style="text-align:left;padding:0 0 8px">Скопируйте секрет сейчас. Он показывается один раз и не хранится в открытом виде.</p>
    <div class="secret">client_id: ${esc(A.created.id)}</div><div style="height:8px"></div>
    <div class="secret">client_secret: ${esc(A.created.secret)}</div>
    <div class="foot" style="margin-top:10px"><button class="sm-b" data-a="copysecret">Скопировать секрет</button><span class="sp"></span><button class="sm-g" data-a="hidesecret">Готово</button></div></div>`;
}
function appHTML(a){
  return `<div class="ev"><h3>${esc(a.name)}</h3>
    <div class="when">Адрес возврата: ${esc(a.redirect_uri)}</div>
    <div class="secret">client_id: ${esc(a.id)}</div>
    <div class="foot" style="margin-top:10px"><button class="sm-g" data-a="rotate" data-id="${a.id}" data-n="${esc(a.name)}">Новый секрет</button><span class="sp"></span><button class="sm-g" data-a="delapp" data-id="${a.id}" style="color:#ff6b8a">Удалить</button></div>
    <details style="margin-top:12px"><summary style="cursor:pointer;color:#b59cff">Как подключить</summary>
      <p class="hint" style="text-align:left;padding:8px 0">1. Поставьте на свою страницу кнопку. Строку состояния (state) придумайте случайную и проверяйте её при возврате.</p>
      <pre class="snip">${esc(snippetButton(a.id))}</pre>
      <p class="hint" style="text-align:left;padding:8px 0">2. На сервере обменяйте код на данные пользователя. Секрет никогда не попадает в браузер.</p>
      <pre class="snip">${esc(snippetServer(a.id))}</pre>
    </details></div>`;
}
function paint(){
  $('#app').innerHTML=`<div class="page-wrap"><header class="topbar"><a class="ib" href="index.html" title="В чаты">‹</a><div class="brand">Войти через Quik</div><div class="sp"></div></header>
  <div class="page">
    <p class="hint" style="text-align:left;padding:0 0 6px">Подключите свой сайт. Пользователь нажмёт «Войти через Quik», подтвердит вход, и ваш сервер получит логин и имя. Пароли Quik сайту не передаются.</p>
    ${secretHTML()}
    <div class="sec" style="padding-left:0">Новое приложение</div>
    <label class="lbl">Название<input id="an" class="field-i" maxlength="60" placeholder="Например: Мой форум"></label>
    <label class="lbl">Адрес возврата<input id="ar" class="field-i" placeholder="https://myforum.example.com/quik-callback"></label>
    <p class="hint" style="text-align:left;padding:2px 0 8px">Только https:// (для разработки подойдёт http://localhost). Вернуть пользователя можно только на этот адрес.</p>
    <div style="height:6px"></div><button class="btn" data-a="create">Создать приложение</button>
    <div class="sec" style="padding-left:0">Мои приложения · ${A.list.length} из 5</div>
    ${A.list.map(appHTML).join('')||'<div class="hint">Пока нет приложений</div>'}
  </div></div>`;
}
async function refresh(){await loadList();paint()}

document.addEventListener('click',async e=>{
  const el=e.target.closest('[data-a]');if(!el)return;
  const a=el.dataset.a,id=el.dataset.id;
  try{
    if(a==='create'){
      const name=($('#an').value||'').trim(),redirect=($('#ar').value||'').trim();
      const rows=await val(sb.rpc('create_quik_app',{p_name:name,p_redirect:redirect}));
      const r=rows[0];
      A.created={id:r.client_id,secret:r.client_secret,name};
      toast('Приложение создано');
      return refresh();
    }
    if(a==='rotate'){
      if(!confirm('Создать новый секрет? Старый перестанет работать сразу.'))return;
      const s=await val(sb.rpc('rotate_quik_secret',{p_client:id}));
      A.created={id,secret:s,name:el.dataset.n};
      return paint();
    }
    if(a==='delapp'){
      if(!confirm('Удалить приложение? Вход через Quik на его сайте перестанет работать.'))return;
      await val(sb.from('quik_apps').delete().eq('id',id));
      A.created=null;toast('Приложение удалено');
      return refresh();
    }
    if(a==='copysecret'){
      await navigator.clipboard.writeText(A.created.secret);
      return toast('Секрет скопирован');
    }
    if(a==='hidesecret'){A.created=null;return paint()}
  }catch(err){toast(ru(err))}
});

async function init(){
  const{data:{session}}=await sb.auth.getSession();
  if(!session){location.replace('index.html?next='+encodeURIComponent('apps.html'));return}
  await loadList();paint();
}
init().catch(e=>toast(ru(e)));
