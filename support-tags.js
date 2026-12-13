/* Теги для ответов помощника: {name}, {coins} и т.д.
   Пишутся в фразах Создателя и подставляются при ответе. Неизвестные теги остаются как есть.
   Работает и в браузере, и в Node (для тестов). */
const QTAGS = (function () {
  const RN = { creator: 'Создатель', main_owner: 'Главный овнер', owner: 'Владелец', admin: 'Администратор', moderator: 'Модератор' };
  const FRAME = { frame_ice: 'Ледяная рамка', frame_aurora: 'Северное сияние', frame_galaxy: 'Галактика', frame_crown: 'Корона', creator: 'Создатель' };
  const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
  const WEEK = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];

  /* Время по Москве (UTC+3) без перехода на летнее время */
  const msk = now => new Date((now || Date.now()) + 3 * 3600e3);
  const daysToNY = now => {
    const m = msk(now);
    const target = Date.UTC(m.getUTCFullYear() + 1, 0, 1) - 3 * 3600e3;
    return Math.max(0, Math.floor((target - (now || Date.now())) / 864e5));
  };
  const plural = (n, one, few, many) => {
    const k = n % 100, j = n % 10;
    if (k > 10 && k < 20) return many;
    if (j === 1) return one;
    if (j >= 2 && j <= 4) return few;
    return many;
  };
  const pad = n => String(n).padStart(2, '0');

  /* Каждый тег: функция (ctx) → значение. ctx = {profile, stats, now} */
  const T = {
    name:       c => (c.profile && (c.profile.display_name || c.profile.username)) || 'друг',
    username:   c => (c.profile && c.profile.username) || '',
    mention:    c => '@' + ((c.profile && c.profile.username) || ''),
    coins:      c => (c.profile && c.profile.coins) || 0,
    crystals:   c => (c.profile && c.profile.crystals) || 0,
    coins_rate: () => 50,
    bio:        c => (c.profile && c.profile.bio) || 'не указано',
    role:       c => (c.profile && RN[c.profile.role]) || 'пользователь',
    frame:      c => (c.profile && c.profile.frame_key && FRAME[c.profile.frame_key]) || 'нет',
    banner:     c => (c.profile && c.profile.banner_key) ? 'есть' : 'нет',
    date:       c => { const m = msk(c.now); return `${pad(m.getUTCDate())}.${pad(m.getUTCMonth() + 1)}.${m.getUTCFullYear()}`; },
    date_long:  c => { const m = msk(c.now); return `${m.getUTCDate()} ${MONTHS[m.getUTCMonth()]} ${m.getUTCFullYear()}`; },
    time:       c => { const m = msk(c.now); return `${pad(m.getUTCHours())}:${pad(m.getUTCMinutes())}`; },
    weekday:    c => WEEK[msk(c.now).getUTCDay()],
    month:      c => MONTHS[msk(c.now).getUTCMonth()],
    greeting:   c => { const h = msk(c.now).getUTCHours(); return h < 5 ? 'Доброй ночи' : h < 12 ? 'Доброе утро' : h < 18 ? 'Добрый день' : h < 23 ? 'Добрый вечер' : 'Доброй ночи'; },
    season:     c => { const m = msk(c.now).getUTCMonth(); return [11, 0, 1].includes(m) ? 'зима' : m < 5 ? 'весна' : m < 8 ? 'лето' : 'осень'; },
    days_to_ny: c => daysToNY(c.now),
    countdown:  c => { const d = daysToNY(c.now); return `${d} ${plural(d, 'день', 'дня', 'дней')}`; },
    advent_day: c => { const m = msk(c.now); return m.getUTCMonth() === 11 ? String(m.getUTCDate()) : 'вне календаря'; },
    pt2_state:  c => (c.stats && c.stats.pt2_open) ? 'открыта' : 'закрыта',
    pt2_best:   c => (c.stats && c.stats.pt2_best) || 0,
    ny_stage:   c => (c.stats && c.stats.ny_stage) || '—',
    friends:    c => (c.stats && c.stats.friends) || 0,
    shop_count: c => (c.stats && c.stats.shop_count) || 0,
    nft_count:  c => (c.stats && c.stats.nft_count) || 0,
    ticket:     c => (c.stats && c.stats.ticket) ? 'открыто' : 'нет',
    fact:       () => (typeof xmasFactToday === 'function' ? xmasFactToday().text : ''),
    app:        () => 'Quik',
    nl:         () => '\n',
  };

  const LIST = [
    ['name', 'Имя или ник'], ['username', 'Логин'], ['mention', '@логин'],
    ['coins', 'Монеты'], ['crystals', 'Кристаллы'], ['coins_rate', 'Монет за кристалл'],
    ['bio', 'Описание'], ['role', 'Роль'], ['frame', 'Рамка'], ['banner', 'Есть ли баннер'],
    ['nft_count', 'Количество NFT'], ['friends', 'Друзья'], ['shop_count', 'Товаров в магазине'],
    ['date', 'Дата'], ['date_long', 'Дата словами'], ['time', 'Время (МСК)'], ['weekday', 'День недели'],
    ['month', 'Месяц'], ['greeting', 'Приветствие по времени'], ['season', 'Сезон'],
    ['days_to_ny', 'Дней до Нового года'], ['countdown', 'До Нового года словами'], ['advent_day', 'День календаря'],
    ['pt2_state', 'PT2 открыта или закрыта'], ['pt2_best', 'Лучший счёт PT2'], ['ny_stage', 'Стадия Новогодней игры'],
    ['ticket', 'Есть ли открытое обращение'], ['fact', 'Факт дня'], ['app', 'Название приложения'], ['nl', 'Перенос строки'],
  ];

  /* Подстановка тегов. Неизвестный {тег} не трогаем. */
  function expand(text, ctx) {
    const c = { profile: null, stats: null, now: Date.now(), ...(ctx || {}) };
    return String(text == null ? '' : text).replace(/\{([a-z0-9_]+)\}/g, (m, k) => (Object.prototype.hasOwnProperty.call(T, k) ? String(T[k](c)) : m));
  }

  return { expand, list: LIST, tags: Object.keys(T) };
})();

if (typeof module !== 'undefined') module.exports = { QTAGS };
