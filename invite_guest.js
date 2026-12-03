/* Quik Invite: страница гостя. Вход не нужен. Имя проверяется на сервере (функция invite_open). */
const INV_ID = (new URLSearchParams(location.search).get('id') || '').trim();

const CAKE = `
<svg class="inv-cake" id="inv-cake" viewBox="0 0 320 300" role="img" aria-label="Торт со свечами">
  <ellipse cx="160" cy="270" rx="150" ry="14" fill="var(--plate)"/>
  <rect x="40" y="190" width="240" height="72" rx="14" fill="var(--cake)"/>
  <path d="M40 190 H280 V204 Q262 226 244 204 Q226 226 208 204 Q190 226 172 204 Q154 226 136 204 Q118 226 100 204 Q82 226 64 204 Q52 216 40 204 Z" fill="var(--frost)"/>
  <circle cx="70" cy="248" r="5" fill="var(--berry)"/><circle cx="110" cy="252" r="5" fill="var(--berry)"/>
  <circle cx="150" cy="248" r="5" fill="var(--berry)"/><circle cx="200" cy="252" r="5" fill="var(--berry)"/>
  <circle cx="240" cy="248" r="5" fill="var(--berry)"/>
  <rect x="80" y="130" width="160" height="62" rx="12" fill="var(--cake)"/>
  <path d="M80 130 H240 V142 Q224 160 208 142 Q192 160 176 142 Q160 160 144 142 Q128 160 112 142 Q96 160 80 142 Z" fill="var(--frost)"/>
  <rect x="115" y="80" width="90" height="52" rx="10" fill="var(--cake)"/>
  <path d="M115 80 H205 V90 Q196 102 186 90 Q176 102 166 90 Q156 102 146 90 Q136 102 126 90 Q120 100 115 90 Z" fill="var(--frost)"/>
  ${[[128,'#f2a7b5','0.2s'],[146,'#a6d8f2','0.6s'],[156,'#c9b5f5','1.0s'],[166,'#b8e6c1','1.4s'],[184,'#ffe08a','1.8s']]
    .map(([x,c,d]) => `<g>
      <rect x="${x}" y="48" width="8" height="32" rx="2" fill="${c}"/>
      <line x1="${x+4}" y1="46" x2="${x+4}" y2="48" stroke="#333" stroke-width="1.5"/>
      <path class="flame" style="--d:${d}" d="M${x+4} 22 Q${x+11} 34 ${x+4} 46 Q${x-3} 34 ${x+4} 22 Z" fill="#ffd37a"/>
    </g>`).join('')}
</svg>`;

function formView(msg) {
  $('#app').innerHTML = `<section class="inv-card">
    <h1>Приглашение</h1>
    <p class="inv-hint">Введи своё имя, чтобы открыть приглашение.</p>
    <label class="inv-label" for="inv-name">Твоё имя</label>
    <input id="inv-name" class="inv-input" type="text" autocomplete="off" placeholder="Введи имя" maxlength="60">
    <button id="inv-open" class="inv-btn">Открыть</button>
    <div id="inv-err">${msg ? `<p class="inv-error">${esc(msg)}</p>` : ''}</div>
  </section>`;
  const input = $('#inv-name');
  input.focus();
  $('#inv-open').addEventListener('click', openFor);
  input.addEventListener('keydown', e => { if (e.key === 'Enter') openFor(); });
}

function messageView(text) {
  $('#app').innerHTML = `<section class="inv-card"><h1>Quik Invite</h1><p class="inv-hint">${esc(text)}</p></section>`;
}

function showInvitation(text) {
  $('#app').innerHTML = `<section class="inv-card inv-stage">
    <div class="inv-stage-cake">${CAKE}</div>
    <div class="inv-text" id="inv-text"></div>
  </section>`;
  $('#inv-text').textContent = text;
  setTimeout(() => $('#inv-cake').classList.add('lit'), 400);
  setTimeout(() => $('#inv-text').classList.add('show'), 2600);
}

async function openFor() {
  const name = ($('#inv-name')?.value || '').trim();
  if (!name) return;
  const btn = $('#inv-open');
  btn.disabled = true;
  try {
    const { data, error } = await sb.rpc('invite_open', { p_slug: INV_ID, p_name: name });
    if (error) throw error;
    if (data?.status === 'ok') return showInvitation(data.text);
    if (data?.status === 'not_in_list') return formView(`Извини, имени «${name}» нет в списке приглашённых.`);
    if (data?.status === 'not_found') return messageView('Приглашение не найдено. Возможно, ссылка неверная или его удалили.');
    formView('Введи имя.');
  } catch (e) {
    formView(ru(e));
  } finally {
    btn.disabled = false;
  }
}

async function init() {
  if (!/^[0-9a-f]{12}$/i.test(INV_ID)) {
    return messageView('Ссылка неверная. Откройте приглашение по адресу, который вам прислали.');
  }
  const { data: exists, error } = await sb.rpc('invite_check', { p_slug: INV_ID });
  if (error) throw error;
  if (!exists) return messageView('Приглашение не найдено. Возможно, ссылка неверная или его удалили.');
  formView('');
}

init().catch(e => messageView(ru(e)));
