/* Таблица событий в левом верхнем углу. Подключается на любой странице с Supabase.
   Показывает ближайшие события. Свернуть или развернуть можно кнопкой; выбор запоминается. */
(function () {
  const KEY = 'quik_evtab_open';
  let root = null, open = false, rows = [], me = null, timer = 0;

  const when = iso => {
    const d = new Date(iso);
    return d.toLocaleString('ru', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  };
  const esc2 = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  async function refresh() {
    if (!root) return;
    const { data: { session } } = await sb.auth.getSession();
    if (!session) { root.hidden = true; return; }
    root.hidden = false;
    me = session.user.id;
    const now = new Date().toISOString();
    const { data: evs } = await sb.from('events').select('id,title,starts_at').gte('starts_at', now).order('starts_at', { ascending: true }).limit(6);
    const { data: signs } = await sb.from('event_signups').select('event_id,user_id');
    const counts = {}, mine = new Set();
    (signs || []).forEach(s => { counts[s.event_id] = (counts[s.event_id] || 0) + 1; if (s.user_id === me) mine.add(s.event_id); });
    rows = (evs || []).map(e => ({ ...e, count: counts[e.id] || 0, mine: mine.has(e.id) }));
    render();
  }

  function render() {
    const body = rows.length
      ? rows.map(r => `<tr class="${r.mine ? 'mine' : ''}"><td class="when">${esc2(when(r.starts_at))}</td><td class="ttl">${esc2(r.title)}${r.mine ? ' <span class="ok">✓</span>' : ''}</td><td class="cnt">${r.count}</td></tr>`).join('')
      : '<tr><td colspan="3" class="empty">Ближайших событий нет</td></tr>';
    root.innerHTML = `<button class="evt-toggle" data-evt-toggle type="button" aria-expanded="${open}">📅 События${rows.length ? ` · ${rows.length}` : ''} <span>${open ? '▴' : '▾'}</span></button>
      <div class="evt-panel" ${open ? '' : 'hidden'}>
        <table class="evt-t"><thead><tr><th>Когда</th><th>Событие</th><th title="Участников">👥</th></tr></thead><tbody>${body}</tbody></table>
        <a class="evt-all" href="events.html">Все события →</a>
      </div>`;
  }

  function mount() {
    if (typeof sb === 'undefined') return;
    root = document.createElement('aside');
    root.id = 'evtab';
    root.className = 'evtab';
    root.hidden = true;
    document.body.appendChild(root);
    if (document.querySelector('.topbar')) document.body.classList.add('has-topbar');
    /* на широком экране таблица открыта по умолчанию, на телефоне свёрнута */
    const saved = localStorage.getItem(KEY);
    open = saved === null ? window.innerWidth >= 1100 : saved === '1';
    root.addEventListener('click', e => {
      if (!e.target.closest('[data-evt-toggle]')) return;
      open = !open;
      localStorage.setItem(KEY, open ? '1' : '0');
      render();
    });
    refresh().catch(() => {});
    clearInterval(timer);
    timer = setInterval(() => refresh().catch(() => {}), 60000);
  }

  document.addEventListener('DOMContentLoaded', mount);
  window.EVTAB = { refresh };
})();
