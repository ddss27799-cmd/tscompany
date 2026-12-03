/* Quik Invite: создание и управление приглашениями. Владелец приглашения — аккаунт Quik. */
const IV = { me: null, list: [], mode: 'list', curId: null, qrId: null };
const IV_DEFAULT_BODY = 'Привет, {name}!\nПриглашаю тебя на день рождения.\nЖду тебя!';

const linkOf = slug => siteBase() + 'i.html?id=' + slug;

function parseNames(raw) {
  const seen = new Set();
  const out = [];
  raw.split(/[\n,]/).map(s => s.trim()).forEach(n => {
    const key = n.toLowerCase().replace(/ё/g, 'е');
    if (n && !seen.has(key)) { seen.add(key); out.push(n); }
  });
  return out;
}

function qrSvg(text) {
  const q = qrcode(0, 'M');
  q.addData(text);
  q.make();
  return q.createSvgTag({ cellSize: 6, margin: 2, scalable: true });
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast('Ссылка скопирована');
  } catch (e) {
    prompt('Скопируйте ссылку', text);
  }
}

async function load() {
  const { data: { session } } = await sb.auth.getSession();
  IV.me = session ? { id: session.user.id } : null;
  IV.list = IV.me
    ? (await val(sb.from('invitations')
        .select('id,slug,title,body,names,created_at')
        .order('created_at', { ascending: false }))) || []
    : [];
}

function loginView() {
  return `<div class="authwrap"><div class="card2">
    <div class="logoS" style="font-size:28px">Quik Invite</div>
    <p class="sub2">Создавай приглашения с тортом и свечами. Войди через Quik, чтобы начать.</p>
    <a class="btn" style="display:block;text-align:center;text-decoration:none;margin-top:16px" href="index.html?next=invite.html">Войти через Quik</a>
  </div></div>`;
}

function formHTML(item) {
  return `<div class="ev">
    <h3>${item ? 'Изменить приглашение' : 'Новое приглашение'}</h3>
    <label class="lbl">Название (видишь только ты)<input id="ivt" class="field-i" maxlength="120" placeholder="Например: День рождения Феди"></label>
    <label class="lbl">Текст приглашения<textarea id="ivb" class="field-i" rows="5" maxlength="2000"></textarea></label>
    <div class="hint" style="margin:4px 0 0">Напиши {name} там, где должно стоять имя гостя.</div>
    <label class="lbl">Имена гостей (каждое с новой строки или через запятую)<textarea id="ivn" class="field-i" rows="5" maxlength="6000" placeholder="Ярослав&#10;Федя&#10;Матвей"></textarea></label>
    <div style="height:8px"></div>
    <div class="foot">
      <button class="sm-b" data-a="save">Сохранить</button>
      <button class="sm-g" data-a="cancel">Отмена</button>
      <span class="sp"></span>
      ${item ? `<button class="sm-g" data-a="del" data-id="${item.id}" style="color:#ff6b8a">🗑 Удалить</button>` : ''}
    </div>
  </div>`;
}

function itemHTML(it) {
  const link = linkOf(it.slug);
  const when = new Date(it.created_at).toLocaleDateString('ru', { day: 'numeric', month: 'long' });
  const qr = IV.qrId === it.id ? `<div style="display:flex;justify-content:center;background:#fff;border-radius:10px;padding:8px;margin-top:10px">${qrSvg(link)}</div>` : '';
  return `<div class="ev">
    <h3>${esc(it.title)}</h3>
    <div class="when">${esc(when)} · гостей: ${(it.names || []).length}</div>
    <div class="txt" style="word-break:break-all;font-size:13px">${esc(link)}</div>
    <div class="foot">
      <button class="sm-b" data-a="copy" data-link="${esc(link)}">Копировать ссылку</button>
      <button class="sm-g" data-a="qr" data-id="${it.id}">QR</button>
      <button class="sm-g" data-a="open" data-link="${esc(link)}">Открыть</button>
      <span class="sp"></span>
      <button class="sm-g" data-a="edit" data-id="${it.id}">✏️</button>
    </div>
    ${qr}
  </div>`;
}

function paint() {
  let body;
  if (!IV.me) {
    body = loginView();
  } else if (IV.mode === 'new' || IV.mode === 'edit') {
    const item = IV.mode === 'edit' ? IV.list.find(x => x.id === IV.curId) : null;
    body = formHTML(item);
  } else {
    const list = IV.list.map(itemHTML).join('') || '<div class="hint">Приглашений пока нет. Создай первое.</div>';
    body = `<div style="margin-bottom:12px"><button class="sm-b" data-a="new">＋ Новое приглашение</button></div>${list}`;
  }
  $('#app').innerHTML = `<div class="page-wrap">
    <header class="topbar"><a class="ib" href="index.html" title="В Quik">‹</a><div class="brand">${qBrand('invite')}Quik Invite</div><div class="sp"></div></header>
    <div class="page">${body}</div>
  </div>`;

  if (IV.me && (IV.mode === 'new' || IV.mode === 'edit')) {
    const item = IV.mode === 'edit' ? IV.list.find(x => x.id === IV.curId) : null;
    $('#ivt').value = item ? item.title : '';
    $('#ivb').value = item ? item.body : IV_DEFAULT_BODY;
    $('#ivn').value = item ? (item.names || []).join('\n') : '';
  }
}

async function save() {
  const title = ($('#ivt').value || '').trim() || 'Приглашение';
  const body = ($('#ivb').value || '').trim();
  const names = parseNames($('#ivn').value || '');
  if (!body) return toast('Напишите текст приглашения');
  if (!names.length) return toast('Добавьте хотя бы одно имя');
  if (names.length > 200) return toast('Не больше 200 имён');

  if (IV.mode === 'new') {
    const { data, error } = await sb.from('invitations')
      .insert({ owner_id: IV.me.id, title, body, names })
      .select('id,slug').single();
    if (error) throw error;
    IV.qrId = null;
    toast('Приглашение создано');
  } else {
    const { error } = await sb.from('invitations')
      .update({ title, body, names, updated_at: new Date().toISOString() })
      .eq('id', IV.curId);
    if (error) throw error;
    toast('Сохранено');
  }
  IV.mode = 'list';
  IV.curId = null;
  await load();
  paint();
}

document.addEventListener('click', async e => {
  const el = e.target.closest('[data-a]');
  if (!el) return;
  const a = el.dataset.a;
  try {
    if (a === 'new') { IV.mode = 'new'; IV.curId = null; return paint(); }
    if (a === 'cancel') { IV.mode = 'list'; IV.curId = null; return paint(); }
    if (a === 'save') return await save();
    if (a === 'edit') { IV.mode = 'edit'; IV.curId = el.dataset.id; return paint(); }
    if (a === 'qr') { IV.qrId = IV.qrId === el.dataset.id ? null : el.dataset.id; return paint(); }
    if (a === 'copy') return copyText(el.dataset.link);
    if (a === 'open') return window.open(el.dataset.link, '_blank', 'noopener');
    if (a === 'del') {
      if (!confirm('Удалить приглашение? Ссылка перестанет работать.')) return;
      const { error } = await sb.from('invitations').delete().eq('id', el.dataset.id);
      if (error) throw error;
      toast('Приглашение удалено');
      IV.mode = 'list'; IV.curId = null;
      await load();
      return paint();
    }
  } catch (err) {
    toast(ru(err));
  }
});

applyTheme();
load().then(paint).catch(e => toast(ru(e)));
