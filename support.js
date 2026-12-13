/* Поддержка: помощник Quik (бот), переписка с модератором и панель сотрудников.
   Бот отвечает локально и сразу. Пароли в историю не сохраняются. */
const STAFF = ['owner', 'main_owner', 'creator', 'admin', 'moderator'];
const SP = { phrases: [], stats: {}, me: null, staff: false, tab: 'bot', bot: null, botMsgs: [], ticket: null, tmsgs: [], tickets: [], cur: null, smsgs: [], draft: '', secret: false, rt: null, busy: false };

const botKey = () => 'quik_bot_v1_' + (SP.me ? SP.me.id : 'anon');
function loadBotHistory() {
  try { SP.botMsgs = JSON.parse(localStorage.getItem(botKey()) || '[]').slice(-80); } catch (e) { SP.botMsgs = []; }
}
function saveBotHistory() {
  try { localStorage.setItem(botKey(), JSON.stringify(SP.botMsgs.slice(-80))); } catch (e) {}
}

async function loadProfile() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return null;
  const { data } = await sb.from('profiles').select('*').eq('id', session.user.id).maybeSingle();
  return data || null;
}

/* ---------- Бот: подключение к аккаунту ---------- */
/* Фразы Создателя и статистика для тегов. Ошибки не должны ломать бота: берём пустые значения. */
async function loadPhrases() {
  try { SP.phrases = (await val(sb.rpc('support_phrases_list'))) || []; } catch (e) { SP.phrases = []; }
}
async function loadStats() {
  const uid = SP.me.id;
  const st = {};
  try {
    const f = await sb.from('friendships').select('id', { count: 'exact', head: true })
      .eq('status', 'accepted').or(`requester.eq.${uid},addressee.eq.${uid}`);
    st.friends = f.count || 0;
  } catch (e) {}
  try { const n = await sb.from('user_nfts').select('id', { count: 'exact', head: true }).eq('user_id', uid); st.nft_count = n.count || 0; } catch (e) {}
  try { const p = await val(sb.rpc('pt2_state')); st.pt2_open = !!p.available; st.pt2_best = p.best || 0; } catch (e) {}
  try { const n = await val(sb.rpc('ny_state')); st.ny_stage = n.stage; } catch (e) {}
  try { const sh = await val(sb.rpc('shop_list')); st.shop_count = (sh.items || []).length; } catch (e) {}
  st.ticket = !!SP.ticket;
  SP.stats = st;
}

function makeBot() {
  return createSupportBot({
    phrases: () => SP.phrases,
    context: () => ({ profile: SP.me, stats: SP.stats, now: Date.now() }),
    profile: () => SP.me,
    verify: async pw => {
      const { error } = await sb.auth.signInWithPassword({ email: emailOf(SP.me.username), password: pw });
      return !error;
    },
    saveProfile: async patch => {
      const { error } = await sb.from('profiles').update(patch).eq('id', SP.me.id);
      if (error) throw error;
      SP.me = { ...SP.me, ...patch };
    },
    setPassword: async p => {
      const { error } = await sb.auth.updateUser({ password: p });
      if (error) throw error;
    },
    escalate: async () => {
      if (SP.ticket) return { ok: true, existing: true };
      await loadTicket();
      if (SP.ticket) return { ok: true, existing: true };
      const { data, error } = await sb.from('support_tickets').insert({ user_id: SP.me.id }).select().single();
      if (error) {
        if (error.code === '23505') { await loadTicket(); return { ok: true, existing: true }; }
        throw error;
      }
      SP.ticket = data;
      return { ok: true, existing: false };
    },
  });
}

/* ---------- Данные обращений ---------- */
async function loadTicket() {
  SP.ticket = (await val(sb.from('support_tickets').select('id,user_id,assigned_to,created_at,assigned:profiles!assigned_to(username,display_name,avatar)').eq('user_id', SP.me.id).maybeSingle())) || null;
  SP.tmsgs = SP.ticket ? ((await val(sb.from('support_messages').select('id,body,kind,created_at,sender_id,sender:profiles!sender_id(username,display_name)').eq('ticket_id', SP.ticket.id).order('created_at'))) || []) : [];
}
async function loadStaff() {
  SP.tickets = (await val(sb.from('support_tickets').select('id,user_id,assigned_to,created_at,profiles:user_id(username,display_name,avatar,role)').order('created_at', { ascending: false }))) || [];
  if (SP.cur && !SP.tickets.some(t => t.id === SP.cur)) { SP.cur = null; SP.smsgs = []; }
  if (SP.cur) SP.smsgs = (await val(sb.from('support_messages').select('id,body,kind,created_at,sender_id,sender:profiles!sender_id(username,display_name)').eq('ticket_id', SP.cur).order('created_at'))) || [];
}

/* ---------- Разметка ---------- */
const tabsHTML = () => {
  const tabs = [['bot', '🤖 Помощник'], ['ticket', '🛟 Модератор']];
  if (SP.staff) tabs.push(['staff', '🗂 Обращения']);
  return `<nav class="tabs sup-tabs">${tabs.map(([k, t]) => `<button class="tab-b ${SP.tab === k ? 'on' : ''}" data-a="tab" data-v="${k}">${t}</button>`).join('')}</nav>`;
};
const botAvatar = () => `<div class="av sm bot-av">Q</div>`;

function botMsgHTML(m) {
  if (m.from === 'sys') return `<div class="day sys-note">${esc(m.text)}</div>`;
  const mine = m.from === 'me';
  return `<div class="bub ${mine ? 'me' : ''}">${mine ? '' : '<div class="who">Помощник Quik</div>'}${esc(m.text)}<div class="tm">${tm(m.at)}</div></div>`;
}
function quickHTML(list) {
  if (!list || !list.length) return '';
  return `<div class="quick-row">${list.map(q => `<button class="chip" data-a="quick" data-v="${esc(q)}">${esc(q)}</button>`).join('')}</div>`;
}
function botBodyHTML() {
  if (!SP.botMsgs.length) return '<div class="hint">Задайте вопрос или выберите действие ниже.</div>';
  return SP.botMsgs.map(botMsgHTML).join('') ;
}
function composerHTML(placeholder, secret, action) {
  return `<form class="cmp ${secret ? 'secret' : ''}" data-a="${action}">
    ${secret ? '<span class="lock" aria-hidden="true">🔒</span>' : ''}
    <input type="${secret ? 'password' : 'text'}" id="sp-in" autocomplete="${secret ? 'current-password' : 'off'}" placeholder="${esc(placeholder)}" class="sp-in" maxlength="2000">
    <button class="send" type="submit" aria-label="Отправить">➤</button>
  </form>`;
}
function botPageHTML() {
  const last = SP.botMsgs[SP.botMsgs.length - 1];
  const quick = last && last.quick ? quickHTML(last.quick) : '';
  const mode = SP.bot.mode();
  const placeholder = mode === 'secret' ? 'Введите пароль аккаунта' : 'Сообщение помощнику';
  return `<div class="pane-col">
    <div class="body" id="bbody">${botBodyHTML()}</div>
    ${quick}
    ${composerHTML(placeholder, mode === 'secret', 'botsend')}
  </div>`;
}
function ticketPageHTML() {
  if (!SP.ticket) return `<div class="empty-pane"><div class="mark">🛟</div><h2>Модератор</h2><p>Если помощник не помог, позовите живого модератора. Он ответит в этом чате.</p><button class="btn" style="max-width:280px;margin:0 auto" data-a="escalate">Позвать модератора</button></div>`;
  const body = SP.tmsgs.length
    ? (() => { let last = ''; return SP.tmsgs.map(m => {
        const d = dayL(m.created_at); const dh = d !== last ? (last = d, `<div class="day">${d}</div>`) : '';
        if (m.kind === 'system') return dh + `<div class="day sys-note">${esc(m.body)}</div>`;
        if (m.kind === 'reset_link') return dh + `<div class="bub"><div class="who">Сброс пароля</div>Нажмите кнопку и задайте новый пароль. Ссылка одноразовая и действует около часа.<div style="margin-top:10px"><a class="sm-b" href="${esc(m.body)}" style="text-decoration:none">Задать новый пароль</a></div></div>`;
        const mine = m.sender_id === SP.me.id;
        return dh + `<div class="bub ${mine ? 'me' : ''}">${mine ? '' : `<div class="who">${esc(m.sender?.display_name || 'Модератор')}</div>`}${esc(m.body)}<div class="tm">${tm(m.created_at)}</div></div>`;
      }).join(''); })()
    : '<div class="hint">Пока пусто. Напишите модератору 👋</div>';
  return `<div class="pane-col"><div class="body" id="tbody">${body}</div>${composerHTML('Сообщение модератору', false, 'ticketsend')}</div>`;
}
function staffPageHTML() {
  const list = SP.tickets.length
    ? SP.tickets.map(t => { const p = t.profiles || { username: '?', avatar: '?' }; return `<div class="item ${t.id === SP.cur ? 'on' : ''}" data-a="open" data-id="${t.id}">${avEl(p, 'sm')}<div class="meta"><div class="nm">${esc(p.display_name || p.username)}</div><div class="sub">@${esc(p.username)} · ${dayL(t.created_at)} ${tm(t.created_at)}</div></div></div>`; }).join('')
    : '<div class="hint">Открытых обращений нет</div>';
  let view = '<div class="empty-pane"><h2>Обращения</h2><p>Выберите обращение слева.</p></div>';
  if (SP.cur) {
    const t = SP.tickets.find(x => x.id === SP.cur);
    const p = t?.profiles || {};
    const body = SP.smsgs.length ? SP.smsgs.map(m => {
      if (m.kind === 'system') return `<div class="day sys-note">${esc(m.body)}</div>`;
      const mine = m.sender_id === SP.me.id;
      return `<div class="bub ${mine ? 'me' : ''}">${mine ? '' : `<div class="who">${esc(m.sender?.username || 'пользователь')}</div>`}${esc(m.body)}<div class="tm">${tm(m.created_at)}</div></div>`;
    }).join('') : '<div class="hint">Пусто</div>';
    view = `<div class="pane-col"><header class="chead staff-head"><button class="ib" data-a="unselect">‹</button><div class="ct"><div class="cn">${esc(p.display_name || p.username || 'Пользователь')}</div><div class="cs">@${esc(p.username || '')}</div></div>
      <button class="sm-g" data-a="resetlink">🔗 Сброс пароля</button><button class="sm-g danger-t" data-a="closet">🗑 Закрыть</button></header>
      <div class="body">${body}</div>${composerHTML('Ответ пользователю', false, 'staffsend')}</div>`;
  }
  return `<div class="staff-wrap"><aside class="tlist">${list}</aside><section class="tview ${SP.cur ? 'open' : ''}">${view}</section></div>`;
}

function paintAll() {
  const view = SP.tab === 'bot' ? botPageHTML() : SP.tab === 'ticket' ? ticketPageHTML() : staffPageHTML();
  $('#app').innerHTML = `<div class="page-wrap sup-page">
    <header class="topbar"><a class="ib" href="index.html" title="В чаты">‹</a>
      <div class="brand">Поддержка</div><div class="sp"></div>
      ${SP.staff ? '<span class="sub">сотрудник</span>' : '<span class="sub online">на связи</span>'}</header>
    ${tabsHTML()}
    <div class="sup-view" id="view">${view}</div></div>`;
  scrollDown();
}
function scrollDown() {
  for (const id of ['bbody', 'tbody']) { const el = $('#' + id); if (el) el.scrollTop = el.scrollHeight; }
}
/* Точечное обновление: добавляем пузырь, без перерисовки всей страницы */
function appendBot(msgs) {
  SP.botMsgs.push(...msgs.map(m => ({ ...m, at: Date.now() })));
  saveBotHistory();
  const box = $('#bbody');
  if (box) {
    const hint = box.querySelector('.hint'); if (hint) hint.remove();
    box.insertAdjacentHTML('beforeend', msgs.map(botMsgHTML).join(''));
    box.scrollTop = box.scrollHeight;
  }
  const last = [...msgs].reverse().find(m => m.quick) || null;
  const qWrap = $('#view .quick-row');
  if (qWrap) qWrap.remove();
  const cmp = $('#view .cmp');
  if (last && last.quick && cmp) cmp.insertAdjacentHTML('beforebegin', quickHTML(last.quick));
  const mode = SP.bot.mode();
  if (cmp) {
    cmp.classList.toggle('secret', mode === 'secret');
    const inp = $('#sp-in');
    if (inp) {
      inp.type = mode === 'secret' ? 'password' : 'text';
      inp.placeholder = mode === 'secret' ? 'Введите пароль аккаунта' : 'Сообщение помощнику';
      inp.autocomplete = mode === 'secret' ? 'current-password' : 'off';
    }
    const lock = cmp.querySelector('.lock');
    if (mode === 'secret' && !lock) cmp.insertAdjacentHTML('afterbegin', '<span class="lock" aria-hidden="true">🔒</span>');
    if (mode !== 'secret' && lock) lock.remove();
  }
}

/* ---------- Действия ---------- */
async function botSend(text, secret) {
  if (!secret) appendBot([{ from: 'me', text }]);
  else appendBot([{ from: 'sys', text: '🔒 Пароль введён. Он не сохраняется.' }]);
  try {
    const replies = await SP.bot.ask(text, { secret });
    appendBot(replies);
  } catch (e) {
    appendBot([{ from: 'bot', text: 'Не получилось выполнить действие: ' + ru(e) }]);
  }
}
async function ticketSend(text) {
  if (!SP.ticket) return toast('Сначала позовите модератора');
  const { error } = await sb.from('support_messages').insert({ ticket_id: SP.ticket.id, sender_id: SP.me.id, kind: 'text', body: text });
  if (error) throw error;
  await loadTicket();
  paintAll();
}
async function staffSend(text) {
  const { error } = await sb.from('support_messages').insert({ ticket_id: SP.cur, sender_id: SP.me.id, kind: 'text', body: text });
  if (error) throw error;
  await loadStaff();
  paintAll();
}

async function act(a, el) {
  switch (a) {
    case 'tab': SP.tab = el.dataset.v; if (SP.tab === 'staff') await loadStaff(); if (SP.tab === 'ticket') await loadTicket(); return paintAll();
    case 'quick': return botSend(el.dataset.v, false);
    case 'escalate': {
      const r = await SP.bot.ask('позови модератора');
      SP.tab = 'ticket';
      await loadTicket();
      appendBot(r);
      return paintAll();
    }
    case 'open': SP.cur = el.dataset.id; await loadStaff(); return paintAll();
    case 'unselect': SP.cur = null; return paintAll();
    case 'resetlink': {
      if (!confirm('Отправить пользователю ссылку для сброса пароля? Пароль вы не увидите, его задаёт сам пользователь.')) return;
      const { error } = await sb.functions.invoke('send-reset-link', { body: { ticket_id: SP.cur } });
      if (error) throw new Error('Не удалось отправить ссылку. Проверьте, что функция send-reset-link развёрнута');
      toast('Ссылка отправлена пользователю'); await loadStaff(); return paintAll();
    }
    case 'closet': {
      if (!confirm('Закрыть обращение? Вся переписка будет удалена без возможности восстановления.')) return;
      const { error } = await sb.from('support_tickets').delete().eq('id', SP.cur);
      if (error) throw error;
      toast('Обращение закрыто'); SP.cur = null; await loadStaff(); return paintAll();
    }
  }
}

function sendCurrent(form) {
  const inp = $('#sp-in');
  const text = (inp?.value || '').trim().slice(0, 2000);
  if (!text) return;
  inp.value = '';
  if (form.dataset.a === 'botsend') {
    const secret = SP.bot.mode() === 'secret';
    return botSend(text, secret);
  }
  if (form.dataset.a === 'ticketsend') return ticketSend(text);
  if (form.dataset.a === 'staffsend') return staffSend(text);
}

document.addEventListener('click', async e => {
  const el = e.target.closest('[data-a]');
  if (!el || el.tagName === 'FORM') return;
  if (SP.busy) return;
  try { await act(el.dataset.a, el); } catch (err) { toast(ru(err)); }
});
document.addEventListener('submit', async e => {
  const form = e.target.closest('form[data-a]');
  if (!form) return;
  e.preventDefault();
  if (SP.busy) return;
  SP.busy = true;
  try { await sendCurrent(form); }
  catch (err) { toast(ru(err)); }
  finally { SP.busy = false; }
});

/* Realtime: обновляем только обращения, бот от сети не зависит */
function startRT() {
  SP.rt = sb.channel('support-live')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'support_messages' }, debounce(async () => {
      if (SP.tab === 'ticket') { await loadTicket(); paintAll(); }
      if (SP.tab === 'staff') { await loadStaff(); paintAll(); }
    }, 300))
    .subscribe();
}

async function init() {
  applyTheme();
  SP.me = await loadProfile();
  if (!SP.me) {
    $('#app').innerHTML = loginGateHTML('support', 'Поддержка', 'Войдите, чтобы написать в поддержку.');
    return;
  }
  SP.staff = STAFF.includes(SP.me.role);
  await loadTicket();
  await Promise.all([loadPhrases(), loadStats()]);
  SP.bot = makeBot();
  loadBotHistory();
  if (!SP.botMsgs.length) SP.botMsgs = SP.bot.greeting().map(m => ({ ...m, at: Date.now() }));
  if (SP.ticket) SP.tab = 'bot';
  paintAll();
  startRT();
}
init().catch(e => toast(ru(e)));
