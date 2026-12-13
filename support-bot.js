/* Помощник Quik: агент поддержки.
   Отвечает сразу и без сети на вопросы. Действия в аккаунте (ник, описание, пароль)
   выполняет только после подтверждения паролем аккаунта.
   Пароль нигде не сохраняется: он уходит только в проверку входа и в смену пароля.
   Модуль не работает с DOM: все внешние вызовы передаются через deps (удобно тестировать). */

function createSupportBot(deps) {
  /* deps: {
       profile(): профиль текущего пользователя,
       verify(password): проверка пароля (true/false),
       saveProfile(patch): сохранить поля профиля,
       setPassword(p): сменить пароль,
       escalate(): открыть обращение к модератору, вернуть {ok, existing}
     } */
  let flow = null;     // активный сценарий: {type, step, data, tries}
  const MAX_TRIES = 5;

  const norm = s => String(s || '').toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
  /* Ответ бота: теги {name}, {coins} и т.д. подставляются из профиля и статистики */
  const bot = (text, extra = {}) => ({
    from: 'bot',
    text: typeof QTAGS !== 'undefined' ? QTAGS.expand(text, deps.context ? deps.context() : {}) : text,
    ...extra,
  });
  const sys = text => ({ from: 'sys', text });

  const QUICK = ['Сменить ник', 'Сменить пароль', 'Описание', 'Баланс', 'Позвать модератора'];

  const FAQ = [
    { re: /(подарочн|промокод|код)/, a: 'Подарочный код вводится в профиле: нажмите аватар в левом верхнем углу и откройте «Подарочный код». Каждый код одноразовый на аккаунт.' },
    { re: /(аватар|картинк|фото)/, a: 'Свою картинку можно загрузить в профиле: «Загрузить свою картинку». Подойдут PNG, JPG, WebP и GIF до 2 МБ.' },
    { re: /(календар|адвент|окошк)/, a: 'В новогоднем календаре каждый день открывается одно окошко с подарком. Награду можно забрать один раз.' },
    { re: /(динозавр|dino|раннер|лидерборд)/, a: 'Динозаврик — раннер. Прокачки покупаются за монеты. В лидерборде показывается лучший результат игрока.' },
    { re: /(мессендж|пространств|звонок|звон)/, a: 'Мессенджеры создаёт владелец Quik, вход по аккаунту Quik. Звонить в мессенджере могут только его участники.' },
    { re: /(рамк|баннер|оформлен)/, a: 'Рамки и баннеры — это предметы из NFT. Рамка показывается вокруг аватара и подсвечивает строку друга.' },
    { re: /(nft|маркет|рынок)/, a: 'NFT и рынок открываются в профиле: кнопка «NFT и рынок».' },
  ];

  const INTENT_ACTION = /(смен|поменя|измен|постав|сделай|хочу|новы|другой|другое|на )/;

  function intentOf(t) {
    if (/^(отмена|отменить|стоп|назад)$/.test(t)) return 'cancel';
    if (/(забыл|не помню|потерял)/.test(t) && /парол/.test(t)) return 'forgot';
    if (/(модер|оператор|живой|человек|позови|соедини|жалоб|баг)/.test(t)) return 'human';
    if (/(ник|имя|псевдоним)/.test(t) && INTENT_ACTION.test(t)) return 'nick';
    if (/парол/.test(t) && INTENT_ACTION.test(t)) return 'pwd';
    if (/(описани|о себе|био|bio|статус)/.test(t) && INTENT_ACTION.test(t)) return 'bio';
    if (/(баланс|монет|кристалл)/.test(t)) return 'balance';
    if (/(что (ты )?умеешь|помощь|команд|help|меню|начать)/.test(t)) return 'help';
    return null;
  }

  /* Значение из фразы вида «смени ник на Гоша»: всё после «на» */
  function valueAfterNa(raw) {
    const m = String(raw).match(/(?:^|\s)на\s+(.+)$/i);
    return m ? m[1].trim() : '';
  }

  function greeting() {
    const p = deps.profile();
    const name = p ? (p.display_name || p.username) : '';
    return [bot(`Привет${name ? ', ' + name : ''}! Я помощник Quik. Отвечу на вопросы и помогу в аккаунте: сменю ник, описание или пароль. Такие действия выполняю только после подтверждения паролем.`, { quick: QUICK })];
  }

  function startFlow(type, prefill) {
    flow = { type, step: type === 'pwd' ? 'current' : 'value', data: {}, tries: 0 };
    if (type === 'pwd') return [bot('Чтобы сменить пароль, сначала подтвердите текущий пароль. Введите его в поле ниже.', { secret: true, placeholder: 'Текущий пароль' })];
    if (type === 'nick') {
      if (prefill) return setValue('nick', prefill);
      return [bot('Какой новый ник? До 40 символов.')];
    }
    if (type === 'bio') {
      if (prefill) return setValue('bio', prefill);
      return [bot('Напишите новое описание (до 200 символов). Или «отмена».')];
    }
    return [];
  }

  function setValue(type, value) {
    const max = type === 'nick' ? 40 : 200;
    const v = String(value).trim();
    if (!v) return [bot('Пустое значение не подходит. Напишите ещё раз или «отмена».')];
    if (v.length > max) return [bot(`Слишком длинно: максимум ${max} символов.`)];
    flow.data.value = v;
    flow.step = 'password';
    const what = type === 'nick' ? `ник «${v}»` : 'описание';
    return [bot(`Меняем на ${what}. Подтвердите паролем аккаунта. Введите его в поле ниже.`, { secret: true, placeholder: 'Пароль аккаунта' })];
  }

  async function finishFlow(p) {
    const { type, data } = flow;
    flow = null;
    if (type === 'nick') {
      await deps.saveProfile({ display_name: data.value });
      return [bot(`Готово. Ваш ник: «${data.value}».`, { quick: QUICK })];
    }
    if (type === 'bio') {
      await deps.saveProfile({ bio: data.value });
      return [bot('Описание обновлено.', { quick: QUICK })];
    }
    return [];
  }

  function failed(msgs) {
    flow.tries += 1;
    if (flow.tries >= MAX_TRIES) {
      flow = null;
      return [...msgs, bot('Слишком много неудачных попыток. Действие отменено. Попробуйте позже.', { quick: QUICK })];
    }
    return [...msgs, bot('Пароль не подошёл. Попробуйте ещё раз или напишите «отмена».', { secret: flow.step !== 'value', placeholder: 'Пароль' })];
  }

  /* Ввод во время активного сценария. secret=true — введён пароль: его текст не попадает в историю. */
  async function handleFlow(raw, secret) {
    const t = norm(raw);
    if (intentOf(t) === 'cancel' && !secret) {
      flow = null;
      return [bot('Хорошо, отменил. Чем ещё помочь?', { quick: QUICK })];
    }
    if (flow.step === 'value') {
      return setValue(flow.type, raw);
    }
    if (flow.step === 'password') {
      const ok = await deps.verify(raw);
      if (!ok) return failed([]);
      return [sys('🔒 Пароль подтверждён'), ...(await finishFlow(raw))];
    }
    if (flow.step === 'current') {
      const ok = await deps.verify(raw);
      if (!ok) return failed([]);
      flow.step = 'new';
      return [sys('🔒 Текущий пароль подтверждён'), bot('Введите новый пароль, минимум 6 символов.', { secret: true, placeholder: 'Новый пароль' })];
    }
    if (flow.step === 'new') {
      if (raw.length < 6) return [bot('Пароль должен быть не короче 6 символов. Введите ещё раз.', { secret: true, placeholder: 'Новый пароль' })];
      await deps.setPassword(raw);
      flow = null;
      return [bot('Пароль изменён. При следующем входе используйте новый.', { quick: QUICK })];
    }
    flow = null;
    return [];
  }

  /* Главная точка входа: текст пользователя → ответы бота */
  async function ask(raw, { secret = false } = {}) {
    if (flow) return handleFlow(raw, secret);
    const t = norm(raw);
    if (!t) return [];
    const intent = intentOf(t);

    /* 1. Действия с аккаунтом и передача модератору — всегда первые */
    if (intent === 'human') {
      const r = await deps.escalate();
      return [bot(r.existing
        ? 'У вас уже есть открытое обращение. Оно открыто во вкладке «Модератор».'
        : 'Обращение создано. Модератор ответит во вкладке «Модератор». Можно писать и здесь, я подскажу по вопросам.', { escalated: true })];
    }
    if (intent === 'forgot') {
      return [bot('Если забыли пароль, напишите модератору: он отправит ссылку для сброса. Нажмите «Позвать модератора».', { quick: ['Позвать модератора'] })];
    }
    if (intent === 'nick') return startFlow('nick', valueAfterNa(raw));
    if (intent === 'pwd') return startFlow('pwd');
    if (intent === 'bio') return startFlow('bio', valueAfterNa(raw));

    /* 2. Фразы, которые написал Создатель */
    const phrases = (deps.phrases && deps.phrases()) || [];
    for (const ph of phrases) {
      if (!ph.active) continue;
      const hit = (ph.triggers || []).some(tr => { const x = norm(tr); return x && t.includes(x); });
      if (hit) return [bot(ph.reply, { quick: QUICK })];
    }

    /* 3. Встроенные ответы */
    if (intent === 'balance') {
      const p = deps.profile() || {};
      return [bot(`Монеты: ${p.coins || 0}. Кристаллы: ${p.crystals || 0}.`, { quick: QUICK })];
    }
    if (intent === 'help') {
      return [bot('Я могу сменить ник, описание или пароль (после подтверждения паролем), показать баланс, ответить про календарь, подарки, рамки, динозаврика и мессенджеры, а также позвать модератора.', { quick: QUICK })];
    }
    if (intent === 'cancel') return [bot('Сейчас ничего не нужно отменять.', { quick: QUICK })];

    for (const f of FAQ) {
      if (f.re.test(t)) return [bot(f.a, { quick: QUICK })];
    }
    return [bot('Не уверен, что я правильно понял. Могу сменить ник, описание или пароль, ответить о календаре, подарках, рамках или позвать модератора.', { quick: QUICK })];
  }

  /* Что сейчас просит ввод: 'secret' (пароль, не сохраняется), 'text' или null */
  function mode() {
    if (!flow) return null;
    if (flow.step === 'password' || flow.step === 'current' || flow.step === 'new') return 'secret';
    return 'text';
  }

  return { ask, greeting, mode, isBusy: () => !!flow, cancel: () => { flow = null; }, _state: () => flow };
}

if (typeof module !== 'undefined') module.exports = { createSupportBot };
