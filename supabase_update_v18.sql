-- ==========================================================
--  QUIK — обновление v18
--  Новый NFT «Динозаврик», подарки от владельца с шансом на NFT,
--  призы в динозаврике, игра «Новогодняя» с глобальным лидербордом.
--  Запускать после v17. Повторный запуск безопасен.
-- ==========================================================

-- 1. NFT «Динозаврик» -----------------------------------------------
insert into nft_items (key, title, drop_chance) values ('dino', 'Динозаврик', 0.02)
on conflict (key) do nothing;

-- 2. Даты: отсчёт адвента начинается с сегодня, игра по расписанию
insert into app_settings (key, value) values
  ('ny_part2_start', '2026-12-12'),
  ('ny_freeze', '2026-12-19')
on conflict (key) do nothing;

-- Отсчёт начинается с сегодняшнего дня (по Москве)
update app_settings set value = app_today()::text, updated_at = now() where key = 'advent_start';

-- При включении новогодней темы отсчёт начинается с того дня, когда её включили
create or replace function set_app_theme(p_theme text) returns text
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); v_old text;
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  if not is_main_owner() then raise exception 'Тему меняет только Главный Овнер'; end if;
  if p_theme not in ('classic','christmas') then raise exception 'Неизвестная тема'; end if;

  select value into v_old from app_settings where key = 'app_theme';
  update app_settings set value = p_theme, updated_at = now(), updated_by = uid where key = 'app_theme';
  if p_theme = 'christmas' and coalesce(v_old, '') <> 'christmas' then
    update app_settings set value = app_today()::text, updated_at = now() where key = 'advent_start';
  end if;
  insert into audit_log (actor_id, target_id, action, value) values (uid, uid, 'theme', p_theme);
  return p_theme;
end $$;

-- 3. Выдача NFT (внутренняя функция, учитывает лимит тиража) ---------
create or replace function mint_nft(p_user uuid, p_key text, p_source text) returns int
language plpgsql security definer set search_path = public as $$
declare v_sn int;
begin
  update nft_items set minted = minted + 1
    where key = p_key and (max_supply is null or minted < max_supply)
    returning minted into v_sn;
  if v_sn is null then return null; end if;
  insert into user_nfts (user_id, item_key, serial, source) values (p_user, p_key, v_sn, p_source);
  return v_sn;
end $$;
revoke all on function mint_nft(uuid, text, text) from public, anon, authenticated;

-- 4. ПОДАРКИ ОТ ВЛАДЕЛЬЦА ---------------------------------------------
-- Коробка с шансом на NFT. Открывается в приложении, шанс задаёт владелец.
create table if not exists gift_boxes (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references profiles(id) on delete cascade,
  source      text not null default 'owner',
  nft_key     text not null references nft_items(key),
  nft_chance  numeric(6,5) not null default 0 check (nft_chance between 0 and 1),
  coins       int not null default 0 check (coins between 0 and 1000),
  created_by  uuid references profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  opened_at   timestamptz,
  won_nft     text
);
alter table gift_boxes enable row level security;
drop policy if exists "gift boxes own read" on gift_boxes;
create policy "gift boxes own read" on gift_boxes for select to authenticated using (user_id = auth.uid());

-- Отправить подарки: одному (по логину) или всем пользователям сразу.
create or replace function owner_send_gift(p_username text, p_count int, p_nft text, p_chance numeric, p_coins int)
returns int language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); n int := 0;
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  if not is_owner() then raise exception 'Подарки отправляет только владелец'; end if;
  if p_count is null or p_count < 1 or p_count > 10 then raise exception 'Количество подарков от 1 до 10'; end if;
  if not exists(select 1 from nft_items where key = p_nft) then raise exception 'Неизвестный NFT'; end if;
  if p_chance is null or p_chance < 0 or p_chance > 1 then raise exception 'Шанс от 0 до 100%%'; end if;
  if p_coins is null or p_coins < 0 or p_coins > 1000 then raise exception 'Монет от 0 до 1000'; end if;

  if p_username is null or trim(p_username) = '' then
    insert into gift_boxes (user_id, source, nft_key, nft_chance, coins, created_by)
      select p.id, 'owner', p_nft, p_chance, p_coins, uid
      from profiles p cross join generate_series(1, p_count)
      where p.banned = false;
  else
    insert into gift_boxes (user_id, source, nft_key, nft_chance, coins, created_by)
      select p.id, 'owner', p_nft, p_chance, p_coins, uid
      from profiles p cross join generate_series(1, p_count)
      where lower(p.username) = lower(trim(p_username));
  end if;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Пользователь не найден'; end if;

  insert into audit_log (actor_id, target_id, action, value)
    values (uid, null, 'gift', p_nft || ' x' || p_count || ' шанс ' || round(p_chance * 100, 2) || '%');
  return n;
end $$;

-- Список неоткрытых подарков
create or replace function gift_boxes_list() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare uid uuid := auth.uid(); v_out jsonb;
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', b.id, 'source', b.source, 'nft', b.nft_key, 'title', i.title,
      'chance', b.nft_chance, 'coins', b.coins, 'created', b.created_at) order by b.created_at), '[]'::jsonb)
    into v_out
    from gift_boxes b join nft_items i on i.key = b.nft_key
    where b.user_id = uid and b.opened_at is null;
  return v_out;
end $$;

-- Открыть подарок: шанс на NFT и монеты
create or replace function open_gift_box(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); b gift_boxes%rowtype; v_sn int; v_bal int;
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  select * into b from gift_boxes where id = p_id and user_id = uid for update;
  if not found then raise exception 'Подарок не найден'; end if;
  if b.opened_at is not null then raise exception 'Подарок уже открыт'; end if;

  if random() < b.nft_chance then
    v_sn := mint_nft(uid, b.nft_key, 'gift-' || b.source);
  end if;

  perform set_config('quik.redeem', '1', true);
  update profiles set coins = coins + b.coins where id = uid returning coins into v_bal;
  update gift_boxes set opened_at = now(), won_nft = case when v_sn is null then null else b.nft_key end
    where id = p_id;

  return jsonb_build_object(
    'nft', case when v_sn is null then null else b.nft_key end,
    'serial', v_sn, 'coins', b.coins, 'balance', v_bal);
end $$;

-- 5. ПРИЗЫ В ДИНОЗАВРИКЕ ----------------------------------------------
-- Каждые 1000 очков — одна коробка с призом (до 3 в день).
-- Счёт считается в браузере, поэтому лимит в день ограничивает злоупотребления.
create table if not exists dino_prizes (
  user_id uuid not null references profiles(id) on delete cascade,
  day     date not null,
  boxes   int not null default 0 check (boxes >= 0),
  primary key (user_id, day)
);
alter table dino_prizes enable row level security;

create or replace function dino_prize(p_score int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); v_today date := app_today(); v_done int; v_boxes int;
        v_chance numeric; v_coins int := 0; v_nfts int := 0; v_sn int; v_bal int; i int;
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  if exists(select 1 from profiles where id = uid and banned) then raise exception 'Аккаунт заблокирован'; end if;
  if p_score is null or p_score < 1000 then return jsonb_build_object('boxes', 0); end if;
  if p_score > 100000 then raise exception 'Счёт вне диапазона'; end if;

  insert into dino_prizes (user_id, day, boxes) values (uid, v_today, 0) on conflict do nothing;
  select boxes into v_done from dino_prizes where user_id = uid and day = v_today for update;
  v_boxes := least(floor(p_score / 1000)::int, 3 - v_done);
  if v_boxes <= 0 then return jsonb_build_object('boxes', 0, 'limit', true); end if;
  update dino_prizes set boxes = boxes + v_boxes where user_id = uid and day = v_today;

  select drop_chance into v_chance from nft_items where key = 'dino';
  for i in 1..v_boxes loop
    v_coins := v_coins + 15;
    if random() < v_chance then
      v_sn := mint_nft(uid, 'dino', 'dino-run');
      if v_sn is not null then v_nfts := v_nfts + 1; end if;
    end if;
  end loop;

  perform set_config('quik.redeem', '1', true);
  update profiles set coins = coins + v_coins where id = uid returning coins into v_bal;
  return jsonb_build_object('boxes', v_boxes, 'coins', v_coins, 'nfts', v_nfts, 'balance', v_bal);
end $$;

-- 6. НОВОГОДНЯЯ ИГРА --------------------------------------------------
-- Часть 1: 6 стикеров, подарок за 5 одинаковых.
-- Часть 2 (с 12 декабря): 12 стикеров, подарок за 5 одинаковых или 5 разных.
-- Лидерборд считает открытые подарки. С 19 декабря лидерборд заморожен, игра остаётся.
create table if not exists ny_counts (
  user_id uuid not null references profiles(id) on delete cascade,
  part    int not null check (part in (1, 2)),
  sticker int not null check (sticker between 1 and 12),
  cnt     int not null default 0 check (cnt >= 0),
  primary key (user_id, part, sticker)
);
create table if not exists ny_stats (
  user_id uuid not null references profiles(id) on delete cascade,
  part    int not null check (part in (1, 2)),
  gifts   int not null default 0 check (gifts >= 0),
  primary key (user_id, part)
);
create table if not exists ny_daily (
  user_id uuid not null references profiles(id) on delete cascade,
  day     date not null,
  unwraps int not null default 0 check (unwraps >= 0),
  primary key (user_id, day)
);
alter table ny_counts enable row level security;
alter table ny_stats enable row level security;
alter table ny_daily enable row level security;
drop policy if exists "ny counts own read" on ny_counts;
create policy "ny counts own read" on ny_counts for select to authenticated using (user_id = auth.uid());
drop policy if exists "ny stats own read" on ny_stats;
create policy "ny stats own read" on ny_stats for select to authenticated using (user_id = auth.uid());

create or replace function ny_part() returns int
language sql stable as $$
  select case when app_today() >= (select value::date from app_settings where key = 'ny_part2_start') then 2 else 1 end;
$$;

create or replace function ny_is_active() returns boolean
language sql stable as $$
  select app_today() < (select value::date from app_settings where key = 'ny_freeze');
$$;

-- Подарок за комбинацию: шанс на NFT «Новогодний подарок», +10 монет.
-- Пока лидерборд открыт, засчитывается в статистику.
create or replace function ny_make_gift(p_user uuid, p_part int, p_active boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_chance numeric := case when p_part = 1 then 0.03 else 0.05 end; v_sn int;
begin
  if p_active then
    insert into ny_stats (user_id, part, gifts) values (p_user, p_part, 1)
      on conflict (user_id, part) do update set gifts = ny_stats.gifts + 1;
  end if;
  if random() < v_chance then
    v_sn := mint_nft(p_user, 'gift', 'ny-part' || p_part);
  end if;
  perform set_config('quik.redeem', '1', true);
  update profiles set coins = coins + 10 where id = p_user;
  return jsonb_build_object('nft', case when v_sn is null then null else 'gift' end,
                            'serial', v_sn, 'counted', p_active);
end $$;
revoke all on function ny_make_gift(uuid, int, boolean) from public, anon, authenticated;

-- Распаковать один стикер
create or replace function ny_unwrap() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid(); v_part int := ny_part(); v_active boolean := ny_is_active();
  v_today date := app_today(); v_types int; v_limit int; v_used int;
  v_s int; v_c int; v_combo text := null; v_gift jsonb := null;
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  if exists(select 1 from profiles where id = uid and banned) then raise exception 'Аккаунт заблокирован'; end if;

  v_types := case when v_part = 1 then 6 else 12 end;
  v_limit := case when v_part = 1 then 60 else 100 end;

  insert into ny_daily (user_id, day, unwraps) values (uid, v_today, 0) on conflict do nothing;
  select unwraps into v_used from ny_daily where user_id = uid and day = v_today for update;
  if v_used >= v_limit then raise exception 'На сегодня распаковки закончились. Приходите завтра'; end if;
  update ny_daily set unwraps = unwraps + 1 where user_id = uid and day = v_today;

  v_s := floor(random() * v_types)::int + 1;
  insert into ny_counts (user_id, part, sticker, cnt) values (uid, v_part, v_s, 1)
    on conflict (user_id, part, sticker) do update set cnt = ny_counts.cnt + 1
    returning cnt into v_c;

  if v_c >= 5 then
    update ny_counts set cnt = cnt - 5 where user_id = uid and part = v_part and sticker = v_s;
    v_combo := 'same';
  elsif v_part = 2 and (select count(*) from ny_counts where user_id = uid and part = 2 and cnt > 0) >= 5 then
    update ny_counts set cnt = cnt - 1
      where user_id = uid and part = 2
        and sticker in (select sticker from ny_counts where user_id = uid and part = 2 and cnt > 0 order by sticker limit 5);
    v_combo := 'distinct';
  end if;

  if v_combo is not null then
    v_gift := ny_make_gift(uid, v_part, v_active);
  end if;

  return jsonb_build_object('sticker', v_s, 'count', v_c, 'combo', v_combo,
                            'gift', v_gift, 'left', v_limit - v_used - 1);
end $$;

-- Состояние игры для экрана
create or replace function ny_state() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  uid uuid := auth.uid(); v_part int := ny_part(); v_today date := app_today();
  v_used int; v_limit int; v_counts jsonb; v_gifts int; v_coins int;
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  v_limit := case when v_part = 1 then 60 else 100 end;
  select coalesce((select unwraps from ny_daily where user_id = uid and day = v_today), 0) into v_used;
  select coalesce(jsonb_object_agg(sticker, cnt), '{}'::jsonb) into v_counts
    from ny_counts where user_id = uid and part = v_part and cnt > 0;
  select coalesce(sum(gifts), 0)::int into v_gifts from ny_stats where user_id = uid;
  select coins into v_coins from profiles where id = uid;
  return jsonb_build_object(
    'part', v_part,
    'types', case when v_part = 1 then 6 else 12 end,
    'active', ny_is_active(),
    'freeze', (select value from app_settings where key = 'ny_freeze'),
    'part2_start', (select value from app_settings where key = 'ny_part2_start'),
    'today', v_today,
    'counts', v_counts,
    'gifts', v_gifts,
    'unwraps_left', greatest(v_limit - v_used, 0),
    'limit', v_limit,
    'coins', v_coins);
end $$;

-- Глобальный лидерборд по открытым подаркам (после заморозки не меняется)
create or replace function ny_leaderboard(p_limit int default 50) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare uid uuid := auth.uid(); v_out jsonb;
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'username', x.username, 'display_name', x.display_name, 'gifts', x.gifts, 'me', x.id = uid)
      order by x.gifts desc, x.username), '[]'::jsonb)
    into v_out
    from (
      select p.id, p.username, p.display_name, sum(s.gifts)::int as gifts
      from ny_stats s join profiles p on p.id = s.user_id
      where p.banned = false
      group by p.id, p.username, p.display_name
      having sum(s.gifts) > 0
      order by sum(s.gifts) desc, p.username
      limit least(greatest(coalesce(p_limit, 50), 1), 100)
    ) x;
  return jsonb_build_object('frozen', not ny_is_active(), 'rows', v_out);
end $$;

-- 7. ПРАВА ------------------------------------------------------------
revoke all on function owner_send_gift(text, int, text, numeric, int) from public, anon;
revoke all on function gift_boxes_list()        from public, anon;
revoke all on function open_gift_box(uuid)      from public, anon;
revoke all on function dino_prize(int)          from public, anon;
revoke all on function ny_unwrap()              from public, anon;
revoke all on function ny_state()               from public, anon;
revoke all on function ny_leaderboard(int)      from public, anon;
revoke all on function set_app_theme(text)      from public, anon;

grant execute on function owner_send_gift(text, int, text, numeric, int) to authenticated;
grant execute on function gift_boxes_list()      to authenticated;
grant execute on function open_gift_box(uuid)    to authenticated;
grant execute on function dino_prize(int)        to authenticated;
grant execute on function ny_unwrap()            to authenticated;
grant execute on function ny_state()             to authenticated;
grant execute on function ny_leaderboard(int)    to authenticated;
grant execute on function set_app_theme(text)    to authenticated;
