/* NFT и рынок: мои NFT (надеть, продать), рынок (купить), обмен монет на кристаллы.
   Все проверки, комиссия и переводы — в функциях базы (supabase_update_v22.sql). */
const NM = { tab: 'mine', me: null, nfts: [], market: [], busy: false };
const KIND_NAME = { collectible: 'Коллекционный', frame: 'Рамка', banner: 'Баннер', creator: 'CreatorNFT' };

async function loadAll() {
  await loadNftCatalog();
  const { data: { user } } = await sb.auth.getUser();
  const [me, nfts, market] = await Promise.all([
    val(sb.from('profiles').select('id,username,display_name,avatar,role,coins,crystals,frame_key,banner_key,frame_nft,banner_nft').eq('id', user.id).maybeSingle()),
    val(sb.rpc('nft_inventory')),
    val(sb.rpc('nft_market', { p_limit: 100 })),
  ]);
  NM.me = me;
  NM.nfts = nfts || [];
  NM.market = market || [];
}

/* Превью профиля: баннер и рамка, как у друзей */
function previewHTML() {
  const me = NM.me;
  const off = !me.frame_key && !me.banner_key;
  return `<div class="ev nm-prev">
      ${bannerEl(me)}
      <div class="pcard ${me.role === 'creator' ? 'creator-card' : ''}" style="margin:0">
        ${avEl(me, 'lg')}
        <div><div class="nm">${esc(nameOf(me))} ${roleB(me)}</div>
          <div class="sub">@${esc(me.username)}${me.role === 'creator' ? ' <span class="cr-tag">✦ CreatorNFT</span>' : ''}</div></div>
      </div>
      ${off ? '<p class="hint" style="text-align:left;padding:8px 0 0">Рамка и баннер не надеты. Выберите их во вкладке «Мои NFT».</p>' : ''}
    </div>`;
}

function balanceHTML() {
  return `${COIN_IMG} ${NM.me.coins} · ${CRYS_IMG} ${NM.me.crystals}`;
}

function mineHTML() {
  if (!NM.nfts.length) return '<div class="hint">NFT пока нет. Их дают призы комбинированных подарков, ёлка и задания.</div>';
  return `<div class="nft-grid">${NM.nfts.map(n => {
    const canEquipFrame = n.kind === 'frame' || n.kind === 'creator';
    const canEquipBanner = n.kind === 'banner' || n.kind === 'creator';
    const equip = n.equipped
      ? `<button class="sm-g" data-a="unequip" data-kind="${n.kind === 'banner' ? 'banner' : 'frame'}">Снять</button>`
      : (canEquipFrame || canEquipBanner) && !n.listed
        ? `<button class="sm-b" data-a="equip" data-id="${n.id}">Надеть</button>` : '';
    const sell = !n.tradable
      ? '<small class="hint" style="padding:0">Не передаётся</small>'
      : n.listed || n.equipped ? ''
      : `<input class="field-i nm-price" type="number" min="1" max="100000" placeholder="цена, кристаллов" style="margin:0;flex:1;min-width:0">
         <button class="sm-g" data-a="sell" data-id="${n.id}">Продать</button>`;
    const note = n.listed ? '<small>На продаже</small>' : '';
    return `<div class="nft-card">
        ${nftArt(n.key, '')}
        <b>${esc(n.title)}</b><small>#${n.serial} · ${KIND_NAME[n.kind] || ''}</small>${note}
        <div class="foot" style="flex-wrap:wrap;gap:6px;justify-content:center">${equip}${sell}</div>
      </div>`;
  }).join('')}</div>`;
}

function marketHTML() {
  if (!NM.market.length) return '<div class="hint">На рынке пока пусто. Выставите свой NFT на продажу во вкладке «Мои NFT».</div>';
  return `<div class="nft-grid">${NM.market.map(l => `<div class="nft-card">
      ${nftArt(l.key, '')}
      <b>${esc(l.title)}</b><small>#${l.serial} · @${esc(l.seller)}</small>
      <div class="foot" style="justify-content:center;gap:8px">
        <span>${CRYS_IMG} ${l.price}</span>
        ${l.mine
          ? `<button class="sm-g" data-a="cancel" data-id="${l.id}">Снять лот</button>`
          : `<button class="sm-b" data-a="buy" data-id="${l.id}" ${NM.me.crystals < l.price ? 'disabled' : ''}>Купить</button>`}
      </div></div>`).join('')}</div>
    <p class="hint" style="text-align:left;padding:10px 0 0">Комиссия рынка 5%. Она сгорает при продаже.</p>`;
}

function crystalsHTML() {
  return `<div class="ev">
      <h3>Обмен монет на кристаллы</h3>
      <p class="hint" style="text-align:left;padding:0 0 10px">Курс: 50 монет = 1 кристалл. Кристаллы нужны для покупки NFT на рынке.</p>
      <div class="foot" style="gap:8px"><input id="cr-n" class="field-i" type="number" min="1" max="200" value="1" style="margin:0;flex:1">
        <button class="sm-b" data-a="exchange">Обменять</button></div>
      <p class="hint" style="text-align:left;padding:10px 0 0">Сейчас: ${COIN_IMG} ${NM.me.coins} монет · ${CRYS_IMG} ${NM.me.crystals} кристаллов</p>
    </div>`;
}

function paint() {
  const tabs = [['mine', '💎 Мои NFT'], ['market', '🛒 Рынок'], ['crystals', '✨ Кристаллы']]
    .map(([k, t]) => `<button class="tab-b ${NM.tab === k ? 'on' : ''}" data-tab="${k}">${t}</button>`).join('');
  const body = NM.tab === 'mine' ? mineHTML() : NM.tab === 'market' ? marketHTML() : crystalsHTML();
  $('#app').innerHTML = `<div class="page-wrap">
    <header class="topbar">
      <a class="ib" href="inventory.html" title="Инвентарь">‹</a>
      <div class="brand">${qBrand('inventory')}NFT и рынок</div>
      <div class="sp"></div>
      <span class="sub">${balanceHTML()}</span>
    </header>
    <div class="page">${previewHTML()}<div class="tabs" style="margin-top:12px">${tabs}</div>${body}</div>
  </div>`;
}

async function run(fn) {
  if (NM.busy) return;
  NM.busy = true;
  try {
    await fn();
    await loadAll();
    paint();
  } catch (err) {
    toast(ru(err));
  } finally {
    NM.busy = false;
  }
}

document.addEventListener('click', async e => {
  const tab = e.target.closest('[data-tab]');
  if (tab) { NM.tab = tab.dataset.tab; return paint(); }
  const el = e.target.closest('[data-a]');
  if (!el || NM.busy) return;
  const a = el.dataset.a;

  if (a === 'equip') return run(() => val(sb.rpc('cosm_equip', { p_nft: el.dataset.id })));
  if (a === 'unequip') return run(() => val(sb.rpc('cosm_unequip', { p_kind: el.dataset.kind })));
  if (a === 'sell') {
    const price = parseInt(el.parentElement.querySelector('.nm-price').value, 10);
    if (!price) return toast('Укажите цену в кристаллах');
    return run(async () => {
      await val(sb.rpc('nft_list', { p_nft: el.dataset.id, p_price: price }));
      toast('Выставлено на рынок');
    });
  }
  if (a === 'cancel') return run(() => val(sb.rpc('nft_cancel', { p_listing: el.dataset.id })));
  if (a === 'buy') {
    return run(async () => {
      const r = await val(sb.rpc('nft_buy', { p_listing: el.dataset.id }));
      toast(`Куплено: NFT #${r.serial}`);
    });
  }
  if (a === 'exchange') {
    const n = parseInt(document.querySelector('#cr-n').value, 10);
    if (!n) return toast('Укажите количество');
    return run(async () => {
      const r = await val(sb.rpc('coins_to_crystals', { p_crystals: n }));
      toast(`Кристаллов: ${r.crystals}`);
    });
  }
});

async function init() {
  applyTheme();
  const { data: { session } } = await sb.auth.getSession();
  if (!session) {
    $('#app').innerHTML = loginGateHTML('inventory', 'NFT и рынок', 'Войдите в аккаунт Quik, чтобы управлять NFT и кристаллами.');
    return;
  }
  await loadAll();
  paint();
}
init().catch(e => toast(ru(e)));
