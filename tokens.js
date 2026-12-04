/* API-токены: ключи для скриптов и ботов. Права: чтение и отправка от имени аккаунта. */
const T={list:[],created:null};
const SCOPE_NAME={read:'чтение',send:'отправка'};

function exampleCurl(tok){
  return [
    `curl -X POST "${SUPA_URL}/rest/v1/rpc/api_send_message" \\`,
    `  -H "apikey: ${SUPA_KEY}" -H "Content-Type: application/json" \\`,
    `  -d '{"p_token":"${tok}","p_to":null,"p_body":"Привет из скрипта"}'`,
  ].join('\n');
}
function exampleJS(tok){
  return [
    `const r = await fetch('${SUPA_URL}/rest/v1/rpc/api_get_messages', {`,
    `  method: 'POST',`,
    `  headers: { apikey: '${SUPA_KEY}', 'Content-Type': 'application/json' },`,
    `  body: JSON.stringify({ p_token: '${tok}', p_with: null, p_limit: 20 }),`,
    `});`,
    `const messages = await r.json(); // [{ id, sender, body, created_at }]`,
  ].join('\n');
}

async function loadList(){
  T.list=(await val(sb.from('api_tokens').select('id,name,scopes,created_at,last_used_at,expires_at,revoked').order('created_at',{ascending:false})))||[];
}
function createdHTML(){
  if(!T.created)return'';
  return `<div class="ev"><h3>Новый токен: ${esc(T.created.name)}</h3>
    <p class="hint" style="text-align:left;padding:0 0 8px">Скопируйте токен сейчас. Он показывается один раз и в базе хранится только в виде хэша.</p>
    <div class="secret">${esc(T.created.token)}</div>
    <div class="foot" style="margin-top:10px"><button class="sm-b" data-a="copytok">Скопировать</button><span class="sp"></span><button class="sm-g" data-a="hidetok">Готово</button></div>
    <details style="margin-top:12px"><summary style="cursor:pointer;color:#b59cff">Пример запроса</summary>
      <pre class="snip">${esc(exampleCurl(T.created.token))}</pre>
      <pre class="snip">${esc(exampleJS(T.created.token))}</pre></details></div>`;
}
function tokHTML(t){
  const active=!t.revoked&&!(t.expires_at&&new Date(t.expires_at)<new Date());
  const scopes=(t.scopes||[]).map(s=>SCOPE_NAME[s]||s).join(', ');
  const used=t.last_used_at?`использовался ${dayL(t.last_used_at)} ${tm(t.last_used_at)}`:'ещё не использовался';
  return `<div class="ev"><h3>${esc(t.name)} ${active?'':'<span class="when" style="display:inline">· отозван</span>'}</h3>
    <div class="when">Права: ${esc(scopes)} · создан ${dayL(t.created_at)} · ${esc(used)}${t.expires_at?' · до '+dayL(t.expires_at):''}</div>
    ${active?`<div class="foot"><span class="sp"></span><button class="sm-g" data-a="revoke" data-id="${t.id}" style="color:#ff6b8a">Отозвать</button></div>`:''}</div>`;
}
function paint(){
  const active=T.list.filter(t=>!t.revoked).length;
  $('#app').innerHTML=`<div class="page-wrap"><header class="topbar"><a class="ib" href="index.html" title="В чаты">‹</a><div class="brand">${qBrand('tokens')}API-токены</div><div class="sp"></div></header>
  <div class="page">
    <p class="hint" style="text-align:left;padding:0 0 6px">Токен нужен скриптам и ботам, которые пишут и читают сообщения от вашего имени. Он не даёт войти в аккаунт и не меняет пароль, роли или настройки. Храните его как пароль.</p>
    ${createdHTML()}
    <div class="sec" style="padding-left:0">Новый токен</div>
    <label class="lbl">Название<input id="tn" class="field-i" maxlength="40" placeholder="Например: бот новостей"></label>
    <div class="lbl">Права
      <div class="seg" style="margin-top:6px">
        <label style="flex:1;text-align:center;padding:9px;cursor:pointer"><input type="checkbox" id="tr" checked> чтение</label>
        <label style="flex:1;text-align:center;padding:9px;cursor:pointer"><input type="checkbox" id="ts" checked> отправка</label>
      </div></div>
    <label class="lbl">Срок (дней, необязательно)<input id="td" class="field-i" type="number" min="1" placeholder="без срока"></label>
    <div style="height:6px"></div><button class="btn" data-a="mktok">Создать токен</button>
    <div class="sec" style="padding-left:0">Мои токены · ${active} из 5</div>
    ${T.list.map(tokHTML).join('')||'<div class="hint">Токенов пока нет</div>'}
  </div></div>`;
}
async function refresh(){await loadList();paint()}

document.addEventListener('click',async e=>{
  const el=e.target.closest('[data-a]');if(!el)return;
  const a=el.dataset.a;
  try{
    if(a==='mktok'){
      const name=($('#tn').value||'').trim();
      const scopes=[];if($('#tr').checked)scopes.push('read');if($('#ts').checked)scopes.push('send');
      const days=parseInt($('#td').value||'',10)||null;
      if(!name)return toast('Укажите название');
      if(!scopes.length)return toast('Выберите хотя бы одно право');
      const tok=await val(sb.rpc('create_api_token',{p_name:name,p_scopes:scopes,p_days:days}));
      T.created={name,token:tok};
      toast('Токен создан');
      return refresh();
    }
    if(a==='copytok'){
      try{await navigator.clipboard.writeText(T.created.token);toast('Токен скопирован')}
      catch(err){toast('Скопируйте токен вручную')}
      return;
    }
    if(a==='hidetok'){T.created=null;return paint()}
    if(a==='revoke'){
      if(!confirm('Отозвать токен? Скрипты, которые его используют, перестанут работать сразу.'))return;
      await val(sb.rpc('revoke_api_token',{p_id:el.dataset.id}));
      toast('Токен отозван');
      return refresh();
    }
  }catch(err){toast(ru(err))}
});

async function init(){
  const{data:{session}}=await sb.auth.getSession();
  if(!session){$('#app').innerHTML=loginGateHTML('tokens','API-токены','Токены открывают доступ к данным из вашего кода. Войдите, чтобы управлять ими.');return}
  await loadList();paint();
}
init().catch(e=>toast(ru(e)));
