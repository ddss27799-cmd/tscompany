/* Инвентарь: неоткрытые подарки и NFT. Подарки и NFT можно отправить другому пользователю,
   он получит их и увидит карточку в чате. Передача проверяется на сервере (send_gift_to). */
const INV = { tab: 'gifts', boxes: [], nfts: [], busy: false };

async function load() {
  const [b, n] = await Promise.all([
    val(sb.rpc('gift_boxes_list')),
    val(sb.rpc('nft_inventory')),
  ]);
  INV.boxes = b || [];
  INV.nfts = n || [];
  paint();
}

function giftCard(b) {
  const coins = b.coins ? `+${b.coins} монет · ` : '';
  return `<div class="ev">
    <div class="task-top"><span>Подарок</span><span class="reward">${coins}шанс ${(b.chance * 100).toFixed(1)}%</span></div>
    <h3>Шанс на NFT «${esc(b.title)}»</h3>
    <div class="foot">
      <button class="sm-g" data-a="send" data-kind="box" data-id="${b.id}" data-t="Подарок">Отправить</button>
      <span class="sp"></span>
      <button class="sm-b" data-a="open" data-id="${b.id}">Открыть</button>
    </div></div>`;
}

function nftCard(n) {
  return `<div class="nft-card">
    <img src="${esc(NFT_IMG[n.key] || '')}" alt="">
    <b>${esc(n.title)}</b><small>#${n.serial}</small>
    <button class="sm-g inv-send" data-a="send" data-kind="nft" data-id="${n.id}" data-t="${esc(n.title)} #${n.serial}">Отправить</button>
  </div>`;
}

function paint() {
  const tabs = [['gifts', `🎁 Подарки${INV.boxes.length ? ' · ' + INV.boxes.length : ''}`], ['nft', `💎 NFT${INV.nfts.length ? ' · ' + INV.nfts.length : ''}`]]
    .map(([k, t]) => `<button class="tab-b ${INV.tab === k ? 'on' : ''}" data-tab="${k}">${t}</button>`).join('');
  let body;
  if (INV.tab === 'gifts') {
    body = INV.boxes.map(giftCard).join('') || '<div class="hint">Подарков нет. Их дарят администрация Quik и динозаврик.</div>';
  } else {
    body = INV.nfts.length
      ? `<div class="nft-grid">${INV.nfts.map(nftCard).join('')}</div>`
      : '<div class="hint">NFT пока нет. Они выпадают за задания, подарки и в динозаврике.</div>';
  }
  $('#app').innerHTML = `<div class="page-wrap">
    <header class="topbar">
      <a class="ib" href="index.html" title="В чаты">‹</a>
      <div class="brand">${qBrand('inventory')}Инвентарь</div>
    </header>
    <div class="page"><div class="tabs">${tabs}</div>${body}</div>
  </div>`;
}

/* Окно «Отправить»: логин получателя */
function sendDialog(kind, id, title) {
  const d = document.createElement('div');
  d.className = 'rv';
  d.innerHTML = `<div class="sd-dlg">
    <h2 style="margin:0 0 4px">Отправить</h2>
    <p class="hint" style="text-align:left;padding:0 0 10px">${esc(title)}. Получатель увидит карточку в чате. Отменить отправку нельзя.</p>
    <input id="sd-u" class="field-i" placeholder="Логин получателя" maxlength="40" autocomplete="off">
    <div style="display:flex;gap:8px;margin-top:12px">
      <button class="sm-g" data-close="1" style="flex:1">Отмена</button>
      <button class="btn" id="sd-go" style="flex:1">Отправить</button>
    </div></div>`;
  document.body.appendChild(d);
  setTimeout(() => d.querySelector('#sd-u').focus(), 50);
  d.addEventListener('click', async ev => {
    if (ev.target === d || (ev.target.dataset && ev.target.dataset.close)) return d.remove();
    if (ev.target.id !== 'sd-go' || INV.busy) return;
    const to = d.querySelector('#sd-u').value.trim().replace(/^@/, '');
    if (!to) return toast('Укажите логин получателя');
    INV.busy = true;
    try {
      const r = await val(sb.rpc('send_gift_to', { p_kind: kind, p_id: id, p_to: to }));
      toast(`Отправлено: @${r.to}`);
      d.remove();
      await load();
    } catch (err) {
      toast(ru(err));
    } finally {
      INV.busy = false;
    }
  });
}

document.addEventListener('click', async e => {
  const tab = e.target.closest('[data-tab]');
  if (tab) { INV.tab = tab.dataset.tab; return paint(); }
  const el = e.target.closest('[data-a]');
  if (!el || INV.busy) return;
  if (el.dataset.a === 'send') return sendDialog(el.dataset.kind, el.dataset.id, el.dataset.t);
  if (el.dataset.a === 'open') {
    INV.busy = true;
    el.disabled = true;
    try {
      const r = await val(sb.rpc('open_gift_box', { p_id: el.dataset.id }));
      nftReveal(r.nft, r.serial, r.coins);
      await load();
    } catch (err) {
      toast(ru(err));
    } finally {
      INV.busy = false;
    }
  }
});

async function init() {
  applyTheme();
  const { data: { session } } = await sb.auth.getSession();
  if (!session) {
    $('#app').innerHTML = loginGateHTML('inventory', 'Инвентарь', 'Войдите в аккаунт Quik, чтобы открыть инвентарь.');
    return;
  }
  await load();
}
init().catch(e => toast(ru(e)));
