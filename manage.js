/* Управление: один экран для телефона. Разделы зависят от роли.
   Каждое действие проверяет сервер; здесь только удобный показ. */
const MG = { me: null, pt: null, ny: null, shop: null, phrases: [], edit: null, sec: 'games', busy: false, form: false };
const STAFF = ['owner', 'main_owner', 'creator', 'admin', 'moderator'];

async function load() {
  await loadNftCatalog();
  MG.pt = await val(sb.rpc('pt2_state'));
  MG.ny = await val(sb.rpc('ny_state'));
  MG.shop = await val(sb.rpc('shop_list'));
  MG.phrases = isCreator() ? ((await val(sb.rpc('support_phrases_list'))) || []) : [];
}

const isCreator = () => MG.me.role === 'creator';
const sec = (id, title, body) => `<section class="mg-card" id="${id}"><h3>${title}</h3>${body}</section>`;

function gamesHTML() {
  if (!isCreator()) return '<p class="hint">Играми управляет Создатель.</p>';
  const open = MG.pt.open;
  return `
    <div class="mg-row">
      <div><b>Новогодняя PT2</b><small>${open ? 'открыта для всех' : 'закрыта для всех'}</small></div>
      <button class="${open ? 'sm-g' : 'sm-b'}" data-a="pt2">${open ? 'Закрыть' : 'Открыть'}</button>
    </div>
    <div class="mg-row col">
      <div><b>Стадия Новогодней игры</b><small>Сейчас: ${MG.ny.stage}</small></div>
      <div class="seg">${[1, 2, 3, 4].map(n => `<button class="${MG.ny.stage === n ? 'on' : ''}" data-a="stage" data-n="${n}">${n}</button>`).join('')}</div>
    </div>
    <div class="mg-row">
      <div><b>Лидерборд динозаврика</b><small>Заморозить итоги</small></div>
      <button class="sm-g" data-a="dinofreeze">Заморозить</button>
    </div>
    <div class="mg-row">
      <div><b>Сброс лидерборда</b><small>Новогодней игры</small></div>
      <button class="sm-g danger-t" data-a="resetboard">Сбросить</button>
    </div>`;
}

function shopHTML() {
  const items = MG.shop.items || [];
  const list = items.map(i => `<div class="mg-row">
      <div class="mg-item"><b>${esc(i.emoji)} ${esc(i.title)}</b><small>${i.kind === 'box' ? 'подарок' : 'NFT'} · ${i.price} ${i.currency === 'coins' ? 'монет' : 'кристаллов'} · продано ${i.sold}${i.stock !== null ? ' · остаток ' + i.stock : ''}</small></div>
      <button class="${i.active ? 'sm-g' : 'sm-b'}" data-a="shopactive" data-id="${i.id}" data-on="${i.active ? 0 : 1}">${i.active ? 'Скрыть' : 'Показать'}</button>
    </div>`).join('');
  const nftOpts = Object.keys(NFT_TITLE || {}).map(k => `<option value="${esc(k)}">${esc(NFT_TITLE[k])}</option>`).join('');
  const form = MG.form ? `<form class="mg-form" data-a="shopsave">
      <label class="lbl">Название<input name="title" class="field-i" maxlength="80" required></label>
      <div class="mg-two">
        <label class="lbl">Значок<input name="emoji" class="field-i" maxlength="8" value="🎁"></label>
        <label class="lbl">Тип
          <select name="kind" class="field-i"><option value="box">Подарок (шанс на NFT)</option><option value="nft">Готовый NFT</option></select></label>
      </div>
      <label class="lbl">NFT<select name="nft" class="field-i">${nftOpts}</select></label>
      <div class="mg-two">
        <label class="lbl">Шанс, %<input name="chance" type="number" min="0" max="100" step="0.1" value="15" class="field-i"></label>
        <label class="lbl">Цена<input name="price" type="number" min="1" value="100" class="field-i" required></label>
      </div>
      <div class="mg-two">
        <label class="lbl">Валюта<select name="currency" class="field-i"><option value="coins">Монеты</option><option value="crystals">Кристаллы</option></select></label>
        <label class="lbl">Остаток, пусто = без лимита<input name="stock" type="number" min="0" class="field-i"></label>
      </div>
      <label class="lbl">Описание<input name="description" class="field-i" maxlength="300"></label>
      <div class="mg-two"><button type="button" class="btn g" data-a="formcancel">Отмена</button><button class="btn" type="submit">Сохранить</button></div>
    </form>` : `<button class="btn" data-a="newitem">+ Новый товар</button>`;
  return `${list || '<p class="hint">Товаров пока нет.</p>'}${form}
    <a class="sm-g mg-link" href="shop.html">Открыть магазин как игрок →</a>`;
}

function giftsHTML() {
  const nftOpts = Object.keys(NFT_TITLE || {}).map(k => `<option value="${esc(k)}">${esc(NFT_TITLE[k])}</option>`).join('');
  return `<form class="mg-form" data-a="gift">
    <label class="lbl">Логин получателя, пусто = всем<input name="username" class="field-i" placeholder="например, ivan"></label>
    <div class="mg-two">
      <label class="lbl">Подарков<input name="count" type="number" min="1" max="100" value="1" class="field-i"></label>
      <label class="lbl">Шанс, %<input name="chance" type="number" min="0" max="100" step="0.1" value="5" class="field-i"></label>
    </div>
    <label class="lbl">NFT<select name="nft" class="field-i">${nftOpts}</select></label>
    <label class="lbl">Монеты в коробке<input name="coins" type="number" min="0" max="1000" value="0" class="field-i"></label>
    <button class="btn" type="submit">Выдать подарки</button>
  </form>`;
}

function linksHTML() {
  const l = [['shop.html', '🛍 Магазин призов'], ['pt2.html', '🛷 Новогодняя PT2'], ['creator.html', '🌟 Панель Создателя'], ['owner.html', '👑 Панель владельца']];
  return `<div class="mg-links">${l.map(([h, t]) => `<a class="sm-g" href="${h}">${t}</a>`).join('')}</div>`;
}


/* ---------- Помощник поддержки: фразы и теги (только Создатель) ---------- */
function tagsHTML() {
  return QTAGS.list.map(([k, d]) => `<button type="button" class="tag-chip" data-a="tag" data-v="{${k}}" title="${esc(d)}">{${k}}</button>`).join('');
}
function previewText(text) {
  return QTAGS.expand(text || '', { profile: MG.me, stats: MG.phStats || {}, now: Date.now() });
}
function helperHTML() {
  const list = (MG.phrases || []).map(p => `<div class="mg-row">
      <div class="mg-item"><b>${esc((p.triggers || []).join(', '))}</b><small>${esc(p.reply).slice(0, 90)}${p.reply.length > 90 ? '…' : ''}</small></div>
      <div class="mg-acts">
        <button class="${p.active ? 'sm-g' : 'sm-b'}" data-a="phrasetoggle" data-id="${p.id}">${p.active ? 'Выкл' : 'Вкл'}</button>
        <button class="sm-g" data-a="phraseedit" data-id="${p.id}">Изменить</button>
        <button class="sm-g danger-t" data-a="phrasedel" data-id="${p.id}">✕</button>
      </div></div>`).join('');
  const cur = MG.edit && MG.edit !== 'new' ? (MG.phrases || []).find(x => x.id === MG.edit) : null;
  const editing = MG.edit ? (cur || { triggers: [], reply: '', active: true, id: 'new' }) : null;
  const form = editing ? `<form class="mg-form" data-a="phrasesave">
      <input type="hidden" name="id" value="${editing.id === 'new' ? '' : editing.id}">
      <label class="lbl">Слова-триггеры, через запятую (до 10)<input name="triggers" class="field-i" maxlength="400" value="${esc((editing.triggers || []).join(', '))}" placeholder="например: цена, стоимость" required></label>
      <label class="lbl">Ответ бота<textarea name="reply" id="mg-reply" class="field-i" rows="4" maxlength="1000" required>${esc(editing.reply)}</textarea></label>
      <div class="tag-bar">${tagsHTML()}</div>
      <div class="mg-prev"><span class="lbl">Предпросмотр, с вашими данными</span><div id="mg-prev" class="bub">${esc(previewText(editing.reply))}</div></div>
      <label class="mg-check"><input type="checkbox" name="active" ${editing.active ? 'checked' : ''}> Включена</label>
      <div class="mg-two"><button type="button" class="btn g" data-a="phrasecancel">Отмена</button><button class="btn" type="submit">Сохранить</button></div>
    </form>` : `<button class="btn" data-a="phrasenew">+ Новая фраза</button>`;
  return `<p class="hint mg-hint">Фраза срабатывает, если пользователь пишет любое из её слов. Фразы проверяются после действий с паролем и ником, поэтому их не перехватят. Теги подставляются сами: {name} станет ником, {coins} монетами.</p>
    ${list || '<p class="hint">Фраз пока нет. Добавьте первую.</p>'}${form}
    <details class="mg-tags"><summary>Все теги (${QTAGS.list.length})</summary><div class="tag-bar">${tagsHTML()}</div></details>`;
}
function insertTag(tag) {
  const ta = document.getElementById('mg-reply');
  if (!ta) return;
  const a = ta.selectionStart ?? ta.value.length, b = ta.selectionEnd ?? a;
  ta.value = ta.value.slice(0, a) + tag + ta.value.slice(b);
  ta.focus();
  ta.selectionStart = ta.selectionEnd = a + tag.length;
  const pv = document.getElementById('mg-prev');
  if (pv) pv.textContent = previewText(ta.value);
}
async function savePhrase(id, triggers, reply, active) {
  return val(sb.rpc('support_phrase_save', { p_id: id || null, p_triggers: triggers, p_reply: reply, p_active: active }));
}

const SECTIONS = [
  ['games', '🎮 Игры', gamesHTML, () => isCreator()],
  ['shop', '🛍 Магазин', shopHTML, () => true],
  ['gifts', '🎁 Подарки', giftsHTML, () => true],
  ['helper', '🤖 Помощник', helperHTML, () => isCreator()],
  ['links', '🔗 Панели', linksHTML, () => true],
];

function paint() {
  const visible = SECTIONS.filter(s => s[3]());
  if (!visible.find(s => s[0] === MG.sec)) MG.sec = visible[0][0];
  const tabs = visible.map(([k, t]) => `<button class="tab-b ${MG.sec === k ? 'on' : ''}" data-s="${k}">${t}</button>`).join('');
  const cur = visible.find(s => s[0] === MG.sec);
  $('#app').innerHTML = `<div class="page-wrap mg-page">
    <header class="topbar"><a class="ib" href="index.html" title="В чаты">‹</a>
      <div class="brand">Управление</div><div class="sp"></div><span class="sub">${esc(MG.me.role)}</span></header>
    <div class="page">
      <div class="tabs mg-tabs">${tabs}</div>
      <div class="mg-body">${sec(cur[0], cur[1], cur[2]())}</div>
    </div></div>`;
}

async function act(a, el, form) {
  const confirmed = (q) => confirm(q);
  switch (a) {
    case 'pt2':
      await val(sb.rpc('pt2_set_open', { p_open: !MG.pt.open }));
      toast(!MG.pt.open ? 'PT2 открыта для всех' : 'PT2 закрыта'); break;
    case 'stage':
      await val(sb.rpc('creator_set_ny_stage', { p_stage: +el.dataset.n }));
      toast('Стадия ' + el.dataset.n); break;
    case 'dinofreeze':
      if (!confirmed('Заморозить лидерборд динозаврика? Итоги зафиксируются.')) return;
      await val(sb.rpc('creator_set_dino_board', { p_frozen: true }));
      toast('Лидерборд динозаврика заморожен'); break;
    case 'resetboard':
      if (!confirmed('Сбросить лидерборд Новогодней игры? Это нельзя отменить.')) return;
      await val(sb.rpc('reset_ny_leaderboard'));
      toast('Лидерборд обнулён'); break;
    case 'shopactive':
      await val(sb.rpc('shop_set_active', { p_id: el.dataset.id, p_active: el.dataset.on === '1' }));
      toast(el.dataset.on === '1' ? 'Товар показан' : 'Товар скрыт'); break;
    case 'newitem': MG.form = true; return paint();
    case 'formcancel': MG.form = false; return paint();
    case 'shopsave': {
      const f = new FormData(form);
      const kind = f.get('kind');
      const chance = kind === 'box' ? (parseFloat(f.get('chance')) || 0) / 100 : 0;
      const stock = f.get('stock') === '' ? null : parseInt(f.get('stock'), 10);
      await val(sb.rpc('shop_save', {
        p_id: null, p_title: f.get('title'), p_description: f.get('description') || '',
        p_emoji: f.get('emoji') || '🎁', p_kind: kind,
        p_nft_key: kind === 'nft' || kind === 'box' ? f.get('nft') : null,
        p_chance: chance, p_price: parseInt(f.get('price'), 10), p_currency: f.get('currency'),
        p_stock: stock, p_active: true,
      }));
      MG.form = false; toast('Товар добавлен');
      MG.shop = await val(sb.rpc('shop_list')); break;
    }
    case 'gift': {
      const f = new FormData(form);
      const r = await val(sb.rpc('owner_send_gift', {
        p_username: (f.get('username') || '').trim() || null,
        p_count: parseInt(f.get('count'), 10) || 1,
        p_nft: f.get('nft'),
        p_chance: (parseFloat(f.get('chance')) || 0) / 100,
        p_coins: parseInt(f.get('coins'), 10) || 0,
      }));
      toast('Подарки выданы' + (r && r.count ? `: ${r.count}` : '')); break;
    }
    case 'phrasenew': MG.edit = 'new'; return paint();
    case 'phraseedit': MG.edit = el.dataset.id; return paint();
    case 'phrasecancel': MG.edit = null; return paint();
    case 'phrasetoggle': {
      const ph = (MG.phrases || []).find(x => x.id === el.dataset.id);
      if (!ph) return;
      await savePhrase(ph.id, ph.triggers, ph.reply, !ph.active);
      toast(ph.active ? 'Фраза выключена' : 'Фраза включена'); break;
    }
    case 'phrasedel':
      if (!confirmed('Удалить фразу? Её не вернуть.')) return;
      await val(sb.rpc('support_phrase_delete', { p_id: el.dataset.id }));
      toast('Фраза удалена'); MG.edit = null; break;
    case 'phrasesave': {
      const f = new FormData(form);
      const triggers = String(f.get('triggers') || '').split(',').map(x => x.trim()).filter(Boolean);
      await savePhrase(f.get('id') || null, triggers, String(f.get('reply') || ''), !!f.get('active'));
      toast('Фраза сохранена'); MG.edit = null; break;
    }
    default: return;
  }
  if (a !== 'shopsave') { await load(); }
  paint();
}

document.addEventListener('click', async e => {
  const s = e.target.closest('[data-s]');
  if (s) { MG.sec = s.dataset.s; return paint(); }
  const el = e.target.closest('[data-a]');
  if (el && el.dataset.a === 'tag') return insertTag(el.dataset.v);
  if (!el || el.tagName === 'FORM' || MG.busy) return;
  MG.busy = true;
  try { await act(el.dataset.a, el, null); }
  catch (err) { toast(ru(err)); }
  finally { MG.busy = false; }
});
document.addEventListener('input', e => {
  if (e.target.id === 'mg-reply') { const pv = document.getElementById('mg-prev'); if (pv) pv.textContent = previewText(e.target.value); }
});
document.addEventListener('submit', async e => {
  const form = e.target.closest('form[data-a]');
  if (!form) return;
  e.preventDefault();
  if (MG.busy) return;
  MG.busy = true;
  try { await act(form.dataset.a, form, form); }
  catch (err) { toast(ru(err)); }
  finally { MG.busy = false; }
});

async function init() {
  applyTheme();
  const { data: { session } } = await sb.auth.getSession();
  if (!session) {
    $('#app').innerHTML = loginGateHTML('manage', 'Управление', 'Войдите в аккаунт, чтобы открыть управление.');
    return;
  }
  const { data } = await sb.from('profiles').select('id,username,role').eq('id', session.user.id).maybeSingle();
  MG.me = data;
  if (!MG.me || !STAFF.includes(MG.me.role)) {
    $('#app').innerHTML = `<div class="page-wrap"><header class="topbar"><a class="ib" href="index.html">‹</a><div class="brand">Управление</div></header>
      <div class="page"><div class="ev"><h3>Нет доступа</h3><p class="txt">Эта страница только для сотрудников Quik.</p></div></div></div>`;
    return;
  }
  await load();
  paint();
}
init().catch(e => toast(ru(e)));
