-- ==========================================================
--  QUIK — обновление v21
--  1. Лидерборд динозаврика заморожен (создатель может снова включить).
--  2. Новогодняя игра делится на 4 части, которые включает создатель:
--     1 — роллы, 2 — индекс и награды, 3 — комбинатор подарков, 4 — ёлка.
--  Запускать после v20. Повторный запуск безопасен.
-- ==========================================================

-- 1. ЛИДЕРБОРД ДИНОЗАВРИКА: ЗАМОРОЗКА ----------------------------------
insert into app_settings (key, value) values ('dino_board', 'frozen'), ('ny_stage', '1')
on conflict (key) do nothing;

create or replace function dino_board_frozen() returns boolean
language sql stable as $$
  select coalesce((select value = 'frozen' from app_settings where key = 'dino_board'), true);
$$;

-- Счёт не записывается, пока лидерборд заморожен. Возвращается лучший счёт игрока.
create or replace function submit_dino_score(p_score int) returns int
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  if exists(select 1 from profiles where id = uid and banned) then raise exception 'Аккаунт заблокирован'; end if;
  if p_score is null or p_score < 0 or p_score > 100000 then raise exception 'Недопустимый счёт'; end if;
  if dino_board_frozen() then
    return (select max(score) from dino_scores where user_id = uid);
  end if;
  if exists(select 1 from dino_scores where user_id = uid and created_at > now() - interval '3 seconds') then
    raise exception 'Слишком часто';
  end if;
  insert into dino_scores (user_id, score) values (uid, p_score);
  return (select max(score) from dino_scores where user_id = uid);
end $$;

-- Лидерборд: при заморозке пустой
create or replace function get_dino_leaderboard(p_limit int default 20)
returns table (player text, best int)
language sql stable security definer set search_path = public as $$
  select p.username::text, max(s.score)::int
  from dino_scores s join profiles p on p.id = s.user_id
  where p.banned = false and not dino_board_frozen()
  group by p.username
  order by max(s.score) desc
  limit least(greatest(p_limit, 1), 50);
$$;

create or replace function creator_set_dino_board(p_frozen boolean) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if not is_creator() then raise exception 'Лидерборд динозаврика настраивает только Создатель'; end if;
  update app_settings set value = case when p_frozen then 'frozen' else 'open' end, updated_at = now()
    where key = 'dino_board';
  insert into audit_log (actor_id, target_id, action, value)
    values (auth.uid(), null, 'dino_board', case when p_frozen then 'frozen' else 'open' end);
  return p_frozen;
end $$;

-- 2. ЧАСТИ НОВОГОДНЕЙ ИГРЫ ------------------------------------------------
-- Текущая часть (1–4) задаёт создатель.
create or replace function ny_stage() returns int
language sql stable as $$
  select coalesce((select value::int from app_settings where key = 'ny_stage'), 1);
$$;

create or replace function creator_set_ny_stage(p_stage int) returns int
language plpgsql security definer set search_path = public as $$
begin
  if not is_creator() then raise exception 'Части игры включает только Создатель'; end if;
  if p_stage is null or p_stage < 1 or p_stage > 4 then raise exception 'Часть от 1 до 4'; end if;
  update app_settings set value = p_stage::text, updated_at = now() where key = 'ny_stage';
  insert into audit_log (actor_id, target_id, action, value) values (auth.uid(), null, 'ny_stage', p_stage::text);
  return p_stage;
end $$;

-- Индекс: какие стикеры уже найдены (для части 2)
create table if not exists ny_index (
  user_id uuid not null references profiles(id) on delete cascade,
  part    int not null check (part in (1, 2)),
  sticker int not null check (sticker between 1 and 12),
  found_at timestamptz not null default now(),
  primary key (user_id, part, sticker)
);
alter table ny_index enable row level security;
drop policy if exists "ny index own read" on ny_index;
create policy "ny index own read" on ny_index for select to authenticated using (user_id = auth.uid());

-- Ёлка (часть 4)
create table if not exists ny_tree (
  user_id   uuid primary key references profiles(id) on delete cascade,
  points    int not null default 0 check (points >= 0),
  tier      int not null default 0 check (tier between 0 and 3),
  ornaments int not null default 0 check (ornaments between 0 and 20)
);
alter table ny_tree enable row level security;
drop policy if exists "ny tree own read" on ny_tree;
create policy "ny tree own read" on ny_tree for select to authenticated using (user_id = auth.uid());

-- Коробка за комбинацию (часть 1): теперь попадает в инвентарь, а не открывается сразу
create or replace function ny_make_gift(p_user uuid, p_part int, p_active boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_chance numeric := case when p_part = 1 then 0.03 else 0.05 end; v_id uuid;
begin
  if p_active then
    insert into ny_stats (user_id, part, gifts) values (p_user, p_part, 1)
      on conflict (user_id, part) do update set gifts = ny_stats.gifts + 1;
  end if;
  insert into gift_boxes (user_id, source, nft_key, nft_chance, coins)
    values (p_user, 'ny', 'gift', v_chance, 10)
    returning id into v_id;
  return jsonb_build_object('box', v_id, 'counted', p_active);
end $$;

-- Распаковка стикера: роллы, комбинации и индекс (награды с части 2)
create or replace function ny_unwrap() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid(); v_part int := ny_part(); v_active boolean := ny_is_active();
  v_today date := app_today(); v_types int; v_limit int; v_used int; v_bonus_left int;
  v_s int; v_c int; v_combo text := null; v_gift jsonb := null;
  v_new int; v_idx int; v_stage int := ny_stage(); v_box_chance numeric;
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  if exists(select 1 from profiles where id = uid and banned) then raise exception 'Аккаунт заблокирован'; end if;

  v_types := case when v_part = 1 then 6 else 12 end;
  v_limit := case when v_part = 1 then 60 else 100 end;

  insert into ny_daily (user_id, day, unwraps) values (uid, v_today, 0) on conflict do nothing;
  select unwraps into v_used from ny_daily where user_id = uid and day = v_today for update;

  if v_used >= v_limit then
    update ny_bonus set rolls = rolls - 1 where user_id = uid and rolls > 0;
    if not found then raise exception 'На сегодня распаковки закончились. Приходите завтра'; end if;
  else
    update ny_daily set unwraps = unwraps + 1 where user_id = uid and day = v_today;
  end if;

  select coalesce((select rolls from ny_bonus where user_id = uid), 0) into v_bonus_left;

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

  -- Индекс: новый стикер найден. С части 2 за него даётся подарок, за полный индекс — ещё один.
  insert into ny_index (user_id, part, sticker) values (uid, v_part, v_s)
    on conflict do nothing returning 1 into v_new;
  if v_new is not null and v_stage >= 2 then
    v_box_chance := case when v_part = 1 then 0.03 else 0.05 end;
    insert into gift_boxes (user_id, source, nft_key, nft_chance, coins)
      values (uid, 'index', 'gift', v_box_chance, 5);
    select count(*) into v_idx from ny_index where user_id = uid and part = v_part;
    if v_idx = v_types then
      insert into gift_boxes (user_id, source, nft_key, nft_chance, coins)
        values (uid, 'index-full', 'gift', case when v_part = 1 then 0.10 else 0.20 end, 50);
    end if;
  end if;

  return jsonb_build_object('sticker', v_s, 'count', v_c, 'combo', v_combo, 'gift', v_gift,
    'index_new', v_new is not null, 'left', greatest(v_limit - v_used - 1, 0), 'bonus', v_bonus_left);
end $$;

-- Часть 3: комбинатор. Два подарка → один: шанс и монеты складываются, лучший NFT сохраняется.
create or replace function ny_combine(p_a uuid, p_b uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid(); ba gift_boxes%rowtype; bb gift_boxes%rowtype;
  v_chance numeric; v_coins int; v_key text; v_id uuid;
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  if ny_stage() < 3 then raise exception 'Комбинатор откроется, когда Создатель включит часть 3'; end if;
  if p_a = p_b then raise exception 'Выберите два разных подарка'; end if;

  select * into ba from gift_boxes where id = p_a and user_id = uid and opened_at is null for update;
  if not found then raise exception 'Подарок не найден или уже открыт'; end if;
  select * into bb from gift_boxes where id = p_b and user_id = uid and opened_at is null for update;
  if not found then raise exception 'Подарок не найден или уже открыт'; end if;

  v_chance := least((ba.nft_chance + bb.nft_chance) * 0.8, 0.5);
  v_coins  := (ba.coins + bb.coins) * 2 + 10;
  v_key    := case when ba.nft_chance >= bb.nft_chance then ba.nft_key else bb.nft_key end;

  delete from gift_boxes where id in (p_a, p_b);
  insert into gift_boxes (user_id, source, nft_key, nft_chance, coins)
    values (uid, 'combine', v_key, v_chance, least(v_coins, 1000))
    returning id into v_id;

  return jsonb_build_object('id', v_id, 'chance', round(v_chance * 100, 2), 'coins', least(v_coins, 1000), 'nft', v_key);
end $$;

-- Часть 4: ёлка. Подарок под ёлкой даёт очки. Ярусы дают NFT: 10 очков — Динозаврик,
-- 25 — Мальчик Q, 50 — Новогодний подарок.
create or replace function ny_tree_put(p_box uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid(); b gift_boxes%rowtype; v_pts int; v_tree ny_tree%rowtype;
  v_new_tier int; v_old_tier int; t int; v_keys text[] := array['dino','boy','gift'];
  v_won jsonb := '[]'::jsonb; v_sn int;
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  if ny_stage() < 4 then raise exception 'Ёлка откроется, когда Создатель включит часть 4'; end if;

  select * into b from gift_boxes where id = p_box and user_id = uid and opened_at is null for update;
  if not found then raise exception 'Подарок не найден или уже открыт'; end if;
  delete from gift_boxes where id = p_box;

  v_pts := greatest(1, round(b.nft_chance * 100)::int + b.coins / 10);
  insert into ny_tree (user_id) values (uid) on conflict do nothing;
  update ny_tree set points = points + v_pts where user_id = uid returning * into v_tree;

  v_new_tier := case when v_tree.points >= 50 then 3 when v_tree.points >= 25 then 2
                     when v_tree.points >= 10 then 1 else 0 end;
  v_old_tier := v_tree.tier;

  for t in (v_old_tier + 1)..v_new_tier loop
    v_sn := mint_nft(uid, v_keys[t], 'tree-tier-' || t);
    if v_sn is not null then
      v_won := v_won || jsonb_build_array(jsonb_build_object('key', v_keys[t], 'serial', v_sn));
    end if;
  end loop;

  if v_new_tier > v_old_tier then
    update ny_tree set tier = v_new_tier where user_id = uid;
  end if;

  return jsonb_build_object('points', v_tree.points, 'tier', greatest(v_new_tier, v_old_tier), 'won', v_won);
end $$;

-- Украсить ёлку: 5 монет за украшение (до 20)
create or replace function ny_tree_decorate() returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); v_bal int; v_orn int;
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  if ny_stage() < 4 then raise exception 'Ёлка откроется, когда Создатель включит часть 4'; end if;
  insert into ny_tree (user_id) values (uid) on conflict do nothing;
  if (select ornaments from ny_tree where user_id = uid) >= 20 then raise exception 'Ёлка уже полностью украшена'; end if;
  select coins into v_bal from profiles where id = uid for update;
  if v_bal < 5 then raise exception 'Нужно 5 монет на украшение'; end if;

  perform set_config('quik.redeem', '1', true);
  update profiles set coins = coins - 5 where id = uid returning coins into v_bal;
  update ny_tree set ornaments = ornaments + 1 where user_id = uid returning ornaments into v_orn;
  return jsonb_build_object('ornaments', v_orn, 'balance', v_bal);
end $$;

-- Состояние игры: часть, индекс, ёлка
create or replace function ny_state() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  uid uuid := auth.uid(); v_part int := ny_part(); v_today date := app_today();
  v_used int; v_limit int; v_counts jsonb; v_gifts int; v_coins int; v_bonus int;
  v_found jsonb; v_tree jsonb;
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  v_limit := case when v_part = 1 then 60 else 100 end;
  select coalesce((select unwraps from ny_daily where user_id = uid and day = v_today), 0) into v_used;
  select coalesce(jsonb_object_agg(sticker, cnt), '{}'::jsonb) into v_counts
    from ny_counts where user_id = uid and part = v_part and cnt > 0;
  select coalesce(sum(gifts), 0)::int into v_gifts from ny_stats where user_id = uid;
  select coins into v_coins from profiles where id = uid;
  select coalesce((select rolls from ny_bonus where user_id = uid), 0) into v_bonus;
  select coalesce(jsonb_agg(sticker order by sticker), '[]'::jsonb) into v_found
    from ny_index where user_id = uid and part = v_part;
  select coalesce(jsonb_build_object('points', points, 'tier', tier, 'ornaments', ornaments),
                  jsonb_build_object('points', 0, 'tier', 0, 'ornaments', 0))
    into v_tree from ny_tree where user_id = uid;
  if v_tree is null then v_tree := jsonb_build_object('points', 0, 'tier', 0, 'ornaments', 0); end if;

  return jsonb_build_object(
    'part', v_part,
    'types', case when v_part = 1 then 6 else 12 end,
    'active', ny_is_active(),
    'freeze', (select value from app_settings where key = 'ny_freeze'),
    'part2_start', (select value from app_settings where key = 'ny_part2_start'),
    'today', v_today,
    'stage', ny_stage(),
    'counts', v_counts,
    'found', v_found,
    'gifts', v_gifts,
    'tree', v_tree,
    'unwraps_left', greatest(v_limit - v_used, 0) + v_bonus,
    'bonus', v_bonus,
    'limit', v_limit,
    'coins', v_coins);
end $$;

-- 3. ПРАВА ------------------------------------------------------------------
revoke all on function dino_board_frozen()                   from public, anon;
revoke all on function creator_set_dino_board(boolean)       from public, anon;
revoke all on function creator_set_ny_stage(int)             from public, anon;
revoke all on function ny_combine(uuid, uuid)                from public, anon;
revoke all on function ny_tree_put(uuid)                     from public, anon;
revoke all on function ny_tree_decorate()                    from public, anon;
revoke all on function ny_make_gift(uuid, int, boolean)      from public, anon, authenticated;
revoke all on function submit_dino_score(int)                from public, anon;
revoke all on function get_dino_leaderboard(int)             from public, anon;

grant execute on function creator_set_dino_board(boolean)    to authenticated;
grant execute on function creator_set_ny_stage(int)          to authenticated;
grant execute on function ny_combine(uuid, uuid)             to authenticated;
grant execute on function ny_tree_put(uuid)                  to authenticated;
grant execute on function ny_tree_decorate()                 to authenticated;
grant execute on function submit_dino_score(int)             to authenticated;
grant execute on function get_dino_leaderboard(int)          to authenticated;
