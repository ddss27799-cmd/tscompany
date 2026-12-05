-- ==========================================================
--  QUIK — обновление v17
--  Главный Овнер, новогодняя тема для всех, адвент-календарь,
--  календарь заданий (30 дней) и NFT.
--  Запускать после v16. Существующие аккаунты и данные не трогаются.
--  Можно запускать повторно.
-- ==========================================================

-- 1. РОЛЬ «ГЛАВНЫЙ ОВНЕР» ----------------------------------------
alter table profiles drop constraint if exists profiles_role_check;
alter table profiles add constraint profiles_role_check
  check (role in ('user','moderator','admin','owner','main_owner'));

-- Главный овнер имеет все права владельца, плюс управляет темой.
create or replace function is_main_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from profiles where id = auth.uid() and role = 'main_owner');
$$;

create or replace function is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from profiles where id = auth.uid() and role in ('owner','main_owner'));
$$;

create or replace function is_admin_or_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from profiles where id = auth.uid() and role in ('owner','main_owner','admin'));
$$;

create or replace function is_support_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from profiles where id = auth.uid() and role in ('owner','main_owner','admin','moderator'));
$$;

create or replace function is_courier() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from profiles where id = auth.uid() and role in ('owner','main_owner','admin') and banned = false);
$$;

-- Правила профиля. Главного овнера назначает только SQL, из приложения его не выдать и не забрать.
create or replace function guard_role() returns trigger
language plpgsql security definer set search_path = public as $$
declare actor text;
begin
  select role into actor from profiles where id = auth.uid();

  if new.coins is distinct from old.coins and auth.uid() is not null
     and coalesce(current_setting('quik.redeem', true), '') <> '1' then
    raise exception 'Баланс меняется только через подарочный код';
  end if;

  if new.role is distinct from old.role then
    if auth.uid() is not null then
      if actor not in ('owner','main_owner') then
        raise exception 'Менять роль может только владелец';
      end if;
      if new.role = 'main_owner' then
        raise exception 'Главного овнера назначает только SQL';
      end if;
      if old.role = 'main_owner' and actor <> 'main_owner' then
        raise exception 'Главного овнера может менять только он сам';
      end if;
    end if;
    insert into audit_log (actor_id, target_id, action, value)
      values (auth.uid(), old.id, 'role', new.role);
  end if;

  if new.banned is distinct from old.banned then
    if auth.uid() is not null then
      if actor not in ('owner','main_owner','admin') then
        raise exception 'Банить может только администрация';
      end if;
      if actor = 'admin' and old.role in ('owner','main_owner','admin') then
        raise exception 'Администратор не может банить владельца или администратора';
      end if;
    end if;
    insert into audit_log (actor_id, target_id, action, value)
      values (auth.uid(), old.id, 'ban', new.banned::text);
  end if;

  if auth.uid() is not null and actor = 'admin' and auth.uid() <> old.id
     and (new.username, new.display_name, new.avatar, new.bio)
         is distinct from (old.username, old.display_name, old.avatar, old.bio) then
    raise exception 'Администратор может менять у других только бан';
  end if;

  return new;
end $$;

-- 2. ТЕМА ДЛЯ ВСЕХ --------------------------------------------------
-- Одна общая тема: classic (как было) или christmas (новогодняя).
create table if not exists app_settings (
  key        text primary key,
  value      text not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references profiles(id) on delete set null
);

insert into app_settings (key, value) values
  ('app_theme', 'classic'),
  ('advent_start', '2026-12-01')
on conflict (key) do nothing;

alter table app_settings enable row level security;
drop policy if exists "settings read" on app_settings;
create policy "settings read" on app_settings for select to anon, authenticated using (true);
-- записи только через функции ниже

-- Realtime: чтобы смена темы сразу приходила всем открытым вкладкам
do $$ begin
  alter publication supabase_realtime add table app_settings;
exception when duplicate_object then null;
          when undefined_object then null;
end $$;

create or replace function get_app_theme() returns text
language sql stable security definer set search_path = public as $$
  select coalesce((select value from app_settings where key = 'app_theme'), 'classic');
$$;

create or replace function set_app_theme(p_theme text) returns text
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  if not is_main_owner() then raise exception 'Тему меняет только Главный Овнер'; end if;
  if p_theme not in ('classic','christmas') then raise exception 'Неизвестная тема'; end if;
  update app_settings set value = p_theme, updated_at = now(), updated_by = uid where key = 'app_theme';
  insert into audit_log (actor_id, target_id, action, value) values (uid, uid, 'theme', p_theme);
  return p_theme;
end $$;

-- Дата первого окошка адвента (Главный Овнер может сдвинуть)
create or replace function set_advent_start(p_date date) returns date
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  if not is_main_owner() then raise exception 'Дату меняет только Главный Овнер'; end if;
  update app_settings set value = p_date::text, updated_at = now(), updated_by = uid where key = 'advent_start';
  return p_date;
end $$;

-- Сегодняшняя дата по Москве (окошки открываются по ней)
create or replace function app_today() returns date
language sql stable as $$
  select (now() at time zone 'Europe/Moscow')::date;
$$;

-- Календарь работает только когда включена новогодняя тема
create or replace function require_christmas() returns void
language plpgsql stable set search_path = public as $$
begin
  if coalesce((select value from app_settings where key = 'app_theme'), 'classic') <> 'christmas' then
    raise exception 'Календарь открывается, когда включена новогодняя тема';
  end if;
end $$;

-- 3. NFT ----------------------------------------------------------
-- Шансы: мальчик 1%, подарок 15%. На 30-й день задания мальчик выпадает гарантированно.
-- max_supply пустой = без лимита.
create table if not exists nft_items (
  key         text primary key,
  title       text not null,
  drop_chance numeric(6,5) not null default 0 check (drop_chance between 0 and 1),
  max_supply  int check (max_supply is null or max_supply > 0),
  minted      int not null default 0 check (minted >= 0)
);

insert into nft_items (key, title, drop_chance) values
  ('gift', 'Новогодний подарок', 0.15),
  ('boy',  'Мальчик Q',          0.01)
on conflict (key) do nothing;

create table if not exists user_nfts (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references profiles(id) on delete cascade,
  item_key    text not null references nft_items(key),
  serial      int not null,
  source      text not null default '',
  obtained_at timestamptz not null default now(),
  unique (item_key, serial)
);

alter table nft_items enable row level security;
alter table user_nfts enable row level security;
drop policy if exists "nft items read" on nft_items;
create policy "nft items read" on nft_items for select to authenticated using (true);
drop policy if exists "nfts own read" on user_nfts;
create policy "nfts own read" on user_nfts for select to authenticated using (user_id = auth.uid());

-- 4. АДВЕНТ-КАЛЕНДАРЬ (30 окошек, одно в день) -------------------
create table if not exists advent_claims (
  user_id    uuid not null references profiles(id) on delete cascade,
  day_no     int not null check (day_no between 1 and 30),
  reward     int not null,
  claimed_at timestamptz not null default now(),
  primary key (user_id, day_no)
);

alter table advent_claims enable row level security;
drop policy if exists "advent own read" on advent_claims;
create policy "advent own read" on advent_claims for select to authenticated using (user_id = auth.uid());

-- Открыть окошко: только в его день, один раз. Обычно 5–30 монет, 30-е окошко — 100.
create or replace function advent_claim(p_day int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); st date; v_reward int; v_bal int;
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  if exists(select 1 from profiles where id = uid and banned) then raise exception 'Аккаунт заблокирован'; end if;
  perform require_christmas();
  if p_day is null or p_day < 1 or p_day > 30 then raise exception 'Неверный номер окошка'; end if;
  select value::date into st from app_settings where key = 'advent_start';
  if app_today() <> st + (p_day - 1) then raise exception 'Окошко открывается только в свой день'; end if;
  if exists(select 1 from advent_claims where user_id = uid and day_no = p_day) then
    raise exception 'Окошко уже открыто';
  end if;

  v_reward := case when p_day = 30 then 100 else 5 + floor(random() * 26)::int end;
  perform set_config('quik.redeem', '1', true);
  update profiles set coins = coins + v_reward where id = uid returning coins into v_bal;
  insert into advent_claims (user_id, day_no, reward) values (uid, p_day, v_reward);
  return jsonb_build_object('reward', v_reward, 'balance', v_bal);
end $$;

-- 5. КАЛЕНДАРЬ ЗАДАНИЙ (30 дней) ---------------------------------
create table if not exists calendar_tasks (
  day_no int primary key check (day_no between 1 and 30),
  title  text not null check (char_length(title) between 1 and 120),
  body   text not null default '' check (char_length(body) <= 500),
  link   text,
  coins  int not null default 20 check (coins between 0 and 1000)
);

create table if not exists task_claims (
  user_id    uuid not null references profiles(id) on delete cascade,
  day_no     int not null check (day_no between 1 and 30),
  coins      int not null,
  nft_key    text references nft_items(key),
  claimed_at timestamptz not null default now(),
  primary key (user_id, day_no)
);

alter table calendar_tasks enable row level security;
alter table task_claims enable row level security;
drop policy if exists "tasks read" on calendar_tasks;
create policy "tasks read" on calendar_tasks for select to authenticated using (true);
drop policy if exists "task claims own read" on task_claims;
create policy "task claims own read" on task_claims for select to authenticated using (user_id = auth.uid());

-- 30 заданий. Меняются в таблице calendar_tasks (SQL Editor или отдельным UPDATE).
insert into calendar_tasks (day_no, title, body, link, coins) values
 ( 1, 'Загляни в чаты',              'Открой список чатов и посмотри, что нового.',                       'index.html',       15),
 ( 2, 'Открой события',              'Посмотри, какие события опубликованы.',                             'events.html',      15),
 ( 3, 'Забег в динозаврике',         'Сыграй хотя бы один забег.',                                        'dino.html',        20),
 ( 4, 'Загляни на маркетплейс',      'Посмотри товары в маркетплейсе.',                                   'marketplace.html', 15),
 ( 5, 'Напиши приглашение',          'Создай приглашение в Quik Invite.',                                 'invite.html',      20),
 ( 6, 'Поменяй картинку профиля',    'Профиль → «Загрузить свою картинку».',                              'index.html',       20),
 ( 7, 'Напиши другу',                'Отправь личное сообщение любому другу.',                            'index.html',       20),
 ( 8, 'Проверь API-токены',          'Открой раздел API-токенов в профиле.',                              'tokens.html',      15),
 ( 9, 'Загляни в поддержку',         'Узнай, как обратиться в поддержку.',                                'support.html',     15),
 (10, 'Два забега',                  'Сыграй в динозаврика два раза подряд.',                             'dino.html',        25),
 (11, 'Запишись на событие',         'Запишись на любое событие.',                                        'events.html',      20),
 (12, 'Поделись приглашением',       'Скопируй ссылку приглашения и отправь её другу.',                   'invite.html',      20),
 (13, 'Напиши в канал',              'Напиши сообщение в любой канал.',                                   'index.html',       20),
 (14, 'Главная Quik',                'Открой главную и выбери приложение.',                               'home.html',        10),
 (15, 'Новогоднее настроение',       'Отправь в любой чат что-нибудь зимнее.',                            'index.html',       15),
 (16, 'Вход через Quik',             'Открой «Войти через Quik» и посмотри, как это работает.',           'apps.html',        20),
 (17, 'Выстави товар',               'Выстави свой товар в маркетплейсе, даже если он не продастся.',     'marketplace.html', 25),
 (18, 'Тёплое пожелание',            'Напиши другу тёплое новогоднее пожелание.',                         'index.html',       20),
 (19, 'Проверь профиль',             'Посмотри свой профиль: имя, аватар, описание.',                     'index.html',       15),
 (20, 'Все события',                 'Загляни во все опубликованные события.',                            'events.html',      20),
 (21, 'Прокачай динозаврика',        'Загляни в динозаврика и прокачай что-нибудь за монеты.',            'dino.html',        25),
 (22, 'Пожелание в канал',           'Напиши новогоднее пожелание в любой канал.',                        'index.html',       20),
 (23, 'Идея для Quik',               'Отправь в поддержку идею, что улучшить в Quik.',                    'support.html',     25),
 (24, 'Проверь мессенджеры',         'Открой любой мессенджер Quik по его ссылке.',                       'index.html',       20),
 (25, 'Пригласи друга',              'Создай приглашение и отправь его другу.',                           'invite.html',      25),
 (26, 'Все приложения',              'Открой главную и посмотри все приложения.',                         'home.html',        15),
 (27, 'Ночной забег',                'Набери в динозаврике 700 очков или больше.',                        'dino.html',        30),
 (28, 'Три сообщения',               'Отправь 3 сообщения в любом чате.',                                 'index.html',       25),
 (29, 'Моя коллекция',               'Открой вкладку «Мои NFT» и посмотри свою коллекцию.',               'calendar.html',    25),
 (30, 'Финальный приз',              'Выполни последнее задание и получи гарантированный NFT «Мальчик Q».', 'index.html',     50)
on conflict (day_no) do nothing;

-- Выполнить задание дня: награда в монетах. Шанс NFT: мальчик 1%, подарок 15%.
-- На 30-й день мальчик выпадает всегда (пока не закончится лимит, если он задан).
create or replace function task_claim(p_day int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid(); st date; t calendar_tasks%rowtype;
  v_nft text := null; v_sn int := null; v_bal int;
  v_chance numeric; v_max int; v_minted int;
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  if exists(select 1 from profiles where id = uid and banned) then raise exception 'Аккаунт заблокирован'; end if;
  perform require_christmas();

  select * into t from calendar_tasks where day_no = p_day;
  if not found then raise exception 'Такого задания нет'; end if;
  select value::date into st from app_settings where key = 'advent_start';
  if app_today() < st + (p_day - 1) then raise exception 'Это задание ещё не открыто'; end if;
  if exists(select 1 from task_claims where user_id = uid and day_no = p_day) then
    raise exception 'Награда за это задание уже получена';
  end if;

  if p_day = 30 then
    v_nft := 'boy';
  else
    select drop_chance, max_supply, minted into v_chance, v_max, v_minted
      from nft_items where key = 'boy' for update;
    if random() < v_chance and (v_max is null or v_minted < v_max) then
      v_nft := 'boy';
    else
      select drop_chance, max_supply, minted into v_chance, v_max, v_minted
        from nft_items where key = 'gift' for update;
      if random() < v_chance and (v_max is null or v_minted < v_max) then
        v_nft := 'gift';
      end if;
    end if;
  end if;

  if v_nft is not null then
    update nft_items set minted = minted + 1
      where key = v_nft and (max_supply is null or minted < max_supply)
      returning minted into v_sn;
    if v_sn is null then
      v_nft := null;   -- лимит исчерпан
    else
      insert into user_nfts (user_id, item_key, serial, source)
        values (uid, v_nft, v_sn, 'task-' || p_day);
    end if;
  end if;

  perform set_config('quik.redeem', '1', true);
  update profiles set coins = coins + t.coins where id = uid returning coins into v_bal;
  insert into task_claims (user_id, day_no, coins, nft_key) values (uid, p_day, t.coins, v_nft);

  return jsonb_build_object('coins', t.coins, 'balance', v_bal, 'nft', v_nft, 'serial', v_sn);
end $$;

-- 6. ВСЁ ДЛЯ ЭКРАНА КАЛЕНДАРЯ (одним запросом) -------------------
create or replace function calendar_state() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  uid uuid := auth.uid(); st date; v_today date := app_today();
  v_theme text; v_coins int; v_adv jsonb; v_tasks jsonb; v_nfts jsonb;
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  select value into v_theme from app_settings where key = 'app_theme';
  select value::date into st from app_settings where key = 'advent_start';
  select coins into v_coins from profiles where id = uid;

  select coalesce(jsonb_agg(jsonb_build_object(
      'day', g.d,
      'date', st + (g.d - 1),
      'unlocked', v_today >= st + (g.d - 1),
      'open_today', v_today = st + (g.d - 1),
      'claimed', c.day_no is not null,
      'reward', c.reward) order by g.d), '[]'::jsonb)
    into v_adv
    from generate_series(1, 30) as g(d)
    left join advent_claims c on c.user_id = uid and c.day_no = g.d;

  select coalesce(jsonb_agg(jsonb_build_object(
      'day', t.day_no,
      'title', t.title,
      'body', t.body,
      'link', t.link,
      'coins', t.coins,
      'unlocked', v_today >= st + (t.day_no - 1),
      'claimed', c.day_no is not null,
      'reward', c.coins,
      'nft', c.nft_key) order by t.day_no), '[]'::jsonb)
    into v_tasks
    from calendar_tasks t
    left join task_claims c on c.user_id = uid and c.day_no = t.day_no;

  select coalesce(jsonb_agg(jsonb_build_object(
      'id', n.id, 'key', n.item_key, 'title', i.title, 'serial', n.serial, 'at', n.obtained_at)
      order by n.obtained_at desc), '[]'::jsonb)
    into v_nfts
    from user_nfts n join nft_items i on i.key = n.item_key
    where n.user_id = uid;

  return jsonb_build_object(
    'theme', coalesce(v_theme, 'classic'),
    'today', v_today,
    'start', st,
    'coins', v_coins,
    'advent', v_adv,
    'tasks', v_tasks,
    'nfts', v_nfts
  );
end $$;

-- 7. ПРАВА НА ФУНКЦИИ ------------------------------------------------
revoke all on function get_app_theme()          from public;
revoke all on function set_app_theme(text)      from public, anon;
revoke all on function set_advent_start(date)   from public, anon;
revoke all on function is_main_owner()          from public, anon;
revoke all on function advent_claim(int)        from public, anon;
revoke all on function task_claim(int)          from public, anon;
revoke all on function calendar_state()         from public, anon;

grant execute on function get_app_theme()        to anon, authenticated;
grant execute on function set_app_theme(text)    to authenticated;
grant execute on function set_advent_start(date) to authenticated;
grant execute on function is_main_owner()        to authenticated;
grant execute on function advent_claim(int)      to authenticated;
grant execute on function task_claim(int)        to authenticated;
grant execute on function calendar_state()       to authenticated;

-- ==========================================================
-- Главного овнера назначает владелец вручную (один раз), из приложения его не выдать:
--   update profiles set role = 'main_owner' where lower(username) = 'логин';
-- Чтобы проверить календарь сегодня, сдвиньте первое окошко на текущую дату:
--   update app_settings set value = '2026-12-05' where key = 'advent_start';
-- ==========================================================
