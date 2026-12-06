/* Магазин призов: подарки с шансом на NFT и готовые NFT за монеты или кристаллы.
   Баланс и остаток проверяет сервер (shop_buy). Здесь только показ и подтверждение. */
const SH = { data: null, filter: 'all', busy: false, sheet: null };

async function load() {
  await loadNftCatalog();
  SH.data = await val(sb.rpc('shop_list'));
}

const cur = c => (c === 'coins' ? COIN_IMG : CRYS_IMG);
const curWord = c => (c === 'coins' ? 'монет' : 'кристаллов');
const visible = () => (SH.data.items || []).filter(i => SH.filter === 'all' || (SH.filter === 'box' ? i.kind === 'box' : i.kind === 'nft'));

function artHTML(it) {
  if (it.kind === 'nft') {
    const img = NFT_IMG[it.nft_key];
    return img ? `<img class="sh-art" src="${esc(img)}" alt="">` : `<div class="sh-art sh-emoji">${esc(it.emoji)}</div>`;
  }
  return `<div class="sh-art sh-emoji">${esc(it.emoji)}</div>`;
}

function cardHTML(it) {
  const soldOut = it.stock !== null && it.stock <= 0;
  const left = it.stock !== null ? `<small class="sh-left">${soldOut ? 'Нет в наличии' : 'Осталось ' + it.stock}</small>` : '';
  const kindTag = it.kind === 'box' ? `Шанс на NFT ${(it.box_chance * 100).toFixed(0)}%` : (NFT_TITLE[it.nft_key] ? 'NFT' : 'NFT');
  return `<article class="sh-card ${soldOut ? 'out' : ''}">
    ${artHTML(it)}
    <div class="sh-body">
      <span class="sh-tag">${esc(kindTag)}</span>
      <h3>${esc(it.title)}</h3>
      <p>${esc(it.description)}</p>
    </div>
    <div class="sh-foot">
      <span class="sh-price">${cur(it.currency)} ${it.price}</span>
      ${left}
      <button class="btn sh-buy" data-a="ask" data-id="${it.id}" ${soldOut ? 'disabled' : ''}>${soldOut ? 'Нет' : 'Купить'}</button>
    </div>
  </article>`;
}

function headerHTML() {
  const d = SH.data;
  return `<header class="topbar">
    <a class="ib" href="index.html" title="В чаты">‹</a>
    <div class="brand">Магазин призов</div><div class="sp"></div>
    ${d.manage ? '<a class="sm-g sh-manage" href="manage.html">⚙ Управление</a>' : ''}
  </header>`;
}

function paint() {
  const d = SH.data;
  const filters = [['all', 'Все'], ['box', '🎁 Подарки'], ['nft', '💎 NFT']]
    .map(([k, t]) => `<button class="tab-b ${SH.filter === k ? 'on' : ''}" data-f="${k}">${t}</button>`).join('');
  const items = visible();
  $('#app').innerHTML = `<div class="page-wrap sh-page">
    ${headerHTML()}
    <div class="page">
      <div class="sh-wallet">
        <div class="sh-chip">${COIN_IMG}<span>${d.coins}</span><small>монет</small></div>
        <div class="sh-chip">${CRYS_IMG}<span>${d.crystals}</span><small>кристаллов</small></div>
      </div>
      <div class="tabs">${filters}</div>
      <div class="sh-grid">${items.length ? items.map(cardHTML).join('') : '<div class="hint">В этом разделе пока пусто.</div>'}</div>
      <p class="hint sh-note">Призы попадают в инвентарь. Коробку можно открыть там же. Шанс на NFT показан честно: он проверяется на сервере.</p>
    </div>
  </div>`;
}

function sheetHTML(it) {
  const d = SH.data;
  const have = it.currency === 'coins' ? d.coins : d.crystals;
  const enough = have >= it.price;
  const after = have - it.price;
  return `<div class="mbg sh-sheet" data-a="closebg"><div class="modal sh-modal" role="dialog" aria-modal="true">
    <div class="mh"><span>Подтвердите покупку</span><button class="ib" data-a="close" aria-label="Закрыть">✕</button></div>
    <div class="sh-confirm">
      ${artHTML(it)}
      <h3>${esc(it.title)}</h3>
      <p class="muted">${esc(it.description)}</p>
      <div class="sh-sum">
        <div><span>Цена</span><b>${cur(it.currency)} ${it.price} ${curWord(it.currency)}</b></div>
        <div><span>Ваш баланс</span><b>${cur(it.currency)} ${have}</b></div>
        <div><span>Останется</span><b class="${enough ? '' : 'bad'}">${enough ? `${cur(it.currency)} ${after}` : 'не хватает ' + (it.price - have)}</b></div>
      </div>
      <button class="btn" data-a="buy" data-id="${it.id}" ${enough ? '' : 'disabled'}>${enough ? 'Купить за ' + it.price : 'Недостаточно ' + curWord(it.currency)}</button>
      ${enough ? '' : '<p class="hint">Монеты и кристаллы можно получить в играх и заданиях.</p>'}
    </div></div></div>`;
}

function openSheet(id) {
  const it = (SH.data.items || []).find(x => x.id === id);
  if (!it) return;
  SH.sheet = id;
  closeSheet(true);
  document.body.insertAdjacentHTML('beforeend', sheetHTML(it));
}
function closeSheet(silent) {
  SH.sheet = null;
  document.querySelectorAll('.sh-sheet').forEach(n => n.remove());
  if (!silent) return;
}

async function buy(id) {
  if (SH.busy) return;
  SH.busy = true;
  const btn = document.querySelector('.sh-sheet [data-a="buy"]');
  if (btn) { btn.disabled = true; btn.textContent = 'Покупаем…'; }
  try {
    const r = await val(sb.rpc('shop_buy', { p_item: id }));
    closeSheet();
    SH.data = await val(sb.rpc('shop_list'));
    paint();
    toast(r.kind === 'box' ? `🎁 «${r.title}» в инвентаре` : `💎 NFT «${r.title}» в инвентаре`);
  } catch (e) {
    toast(ru(e));
    if (btn) { btn.disabled = false; btn.textContent = 'Купить'; }
  } finally { SH.busy = false; }
}

document.addEventListener('click', e => {
  const f = e.target.closest('[data-f]');
  if (f) { SH.filter = f.dataset.f; return paint(); }
  const el = e.target.closest('[data-a]');
  if (!el) return;
  const a = el.dataset.a;
  if (a === 'ask') return openSheet(el.dataset.id);
  if (a === 'buy') return buy(el.dataset.id);
  if (a === 'close') return closeSheet(true);
  if (a === 'closebg' && e.target === el) return closeSheet(true);
});

async function init() {
  applyTheme();
  const { data: { session } } = await sb.auth.getSession();
  if (!session) {
    $('#app').innerHTML = loginGateHTML('shop', 'Магазин призов', 'Войдите в аккаунт Quik, чтобы покупать призы.');
    return;
  }
  await load();
  paint();
}
init().catch(e => toast(ru(e)));
