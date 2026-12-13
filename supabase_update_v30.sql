-- ==========================================================
--  QUIK — обновление v30: инструменты Создателя
--  • Глобальные объявления всем пользователям (на 1 день по умолчанию).
--  • Монеты: выдача с записью в журнал (только Создатель).
--  • Удача: видимый буст шансов на подарки у конкретного игрока, с журналом и сроком.
--  • Журнал действий: все инструменты пишут туда, читает только Создатель.
--  • 3D-мир: подарки, которые Создатель ставит в мире; подбирает игрок, награда выдаётся на сервере.
--  Запускать после v29. Повторный запуск безопасен.
-- ==========================================================

-- 1. Журнал ----------------------------------------------------
create table if not exists admin_log (
  id          uuid primary key default gen_random_uuid(),
  actor_id    uuid references profiles(id) on delete set null,
  action      text not null,
  target_id   uuid references profiles(id) on delete set null,
  details     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
alter table admin_log enable row level security;
drop policy if exists "admin log read" on admin_log;
create policy "admin log read" on admin_log for select to authenticated using (is_creator());

-- 2. Объявления ------------------------------------------------
create table if not exists announcements (
  id          uuid primary key default gen_random_uuid(),
  body        text not null check (char_length(body) between 1 and 500),
  created_by  uuid references profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null default now() + interval '1 day'
);
alter table announcements enable row level security;
drop policy if exists "announcements read" on announcements;
create policy "announcements read" on announcements for select to authenticated using (expires_at > now());

-- 3. Буст удачи (видимый игроку) -------------------------------
create table if not exists user_luck (
  user_id     uuid primary key references profiles(id) on delete cascade,
  percent     int not null check (percent between 0 and 100),
  until       timestamptz not null,
  reason      text not null default '' check (char_length(reason) <= 200),
  set_by      uuid references profiles(id) on delete set null,
  created_at  timestamptz not null default now()
);
alter table user_luck enable row level security;
drop policy if exists "luck read own" on user_luck;
create policy "luck read own" on user_luck for select to authenticated using (user_id = auth.uid() or is_creator());

-- 4. Подарки в 3D-мире -----------------------------------------
create table if not exists world_drops (
  id          uuid primary key default gen_random_uuid(),
  x           numeric(8,2) not null,
  z           numeric(8,2) not null,
  nft_key     text not null references nft_items(key),
  chance      numeric(6,5) not null default 0 check (chance between 0 and 1),
  created_by  uuid references profiles(id) on delete set null,
  claimed_by  uuid references profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  claimed_at  timestamptz
);
alter table world_drops enable row level security;
drop policy if exists "world drops read" on world_drops;
create policy "world drops read" on world_drops for select to authenticated using (true);

-- Служебная: записать действие в журнал
create or replace function admin_log_write(p_action text, p_target uuid, p_details jsonb) returns void language plpgsql security definer set search_path = public as $$
begin
  insert into admin_log (actor_id, action, target_id, details) values (auth.uid(), p_action, p_target, coalesce(p_details, '{}'::jsonb));
end $$;

-- Удача, которая действует прямо сейчас (0, если нет буста)
create or replace function luck_now(p_user uuid) returns int language sql stable security definer set search_path = public as $$
  select coalesce((select percent from user_luck where user_id = p_user and until > now()), 0);
$$;

-- 5. Объявление всем (только Создатель) ------------------------
create or replace function creator_announce(p_body text, p_hours int default 24) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not is_creator() then raise exception 'Только Создатель'; end if;
  if char_length(trim(coalesce(p_body, ''))) = 0 then raise exception 'Напишите текст'; end if;
  if char_length(p_body) > 500 then raise exception 'Не больше 500 символов'; end if;
  insert into announcements (body, created_by, expires_at)
    values (trim(p_body), auth.uid(), now() + make_interval(hours => greatest(1, least(p_hours, 168))))
    returning id into v_id;
  perform admin_log_write('announce', null, jsonb_build_object('id', v_id, 'body', left(p_body, 120)));
  return v_id;
end $$;

-- 6. Выдать монеты (только Создатель) --------------------------
create or replace function creator_grant_coins(p_user uuid, p_amount int, p_reason text default '') returns int language plpgsql security definer set search_path = public as $$
declare v_coins int;
begin
  if not is_creator() then raise exception 'Только Создатель'; end if;
  if p_amount is null or p_amount < 1 or p_amount > 100000 then raise exception 'Сумма от 1 до 100000'; end if;
  perform set_config('quik.redeem', '1', true);
  update profiles set coins = coins + p_amount where id = p_user returning coins into v_coins;
  if not found then raise exception 'Пользователь не найден'; end if;
  perform admin_log_write('grant_coins', p_user, jsonb_build_object('amount', p_amount, 'reason', left(coalesce(p_reason, ''), 200)));
  return v_coins;
end $$;

-- 7. Буст удачи (только Создатель), срок 1–168 часов -----------
create or replace function creator_set_luck(p_user uuid, p_percent int, p_hours int, p_reason text default '') returns timestamptz language plpgsql security definer set search_path = public as $$
declare v_until timestamptz;
begin
  if not is_creator() then raise exception 'Только Создатель'; end if;
  if p_percent is null or p_percent < 0 or p_percent > 100 then raise exception 'Процент от 0 до 100'; end if;
  v_until := now() + make_interval(hours => greatest(1, least(coalesce(p_hours, 1), 168)));
  insert into user_luck (user_id, percent, until, reason, set_by)
    values (p_user, p_percent, v_until, left(coalesce(p_reason, ''), 200), auth.uid())
  on conflict (user_id) do update
    set percent = excluded.percent, until = excluded.until, reason = excluded.reason, set_by = excluded.set_by;
  perform admin_log_write('set_luck', p_user, jsonb_build_object('percent', p_percent, 'until', v_until, 'reason', left(coalesce(p_reason, ''), 200)));
  return v_until;
end $$;

-- 8. Подарок в мире (только Создатель) -------------------------
create or replace function creator_world_drop(p_x numeric, p_z numeric, p_nft text, p_chance numeric) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not is_creator() then raise exception 'Только Создатель'; end if;
  if abs(p_x) > 200 or abs(p_z) > 200 then raise exception 'Точка за пределами мира'; end if;
  if p_chance is null or p_chance < 0 or p_chance > 1 then raise exception 'Шанс от 0 до 1'; end if;
  insert into world_drops (x, z, nft_key, chance, created_by)
    values (p_x, p_z, p_nft, p_chance, auth.uid()) returning id into v_id;
  perform admin_log_write('world_drop', null, jsonb_build_object('id', v_id, 'nft', p_nft, 'x', p_x, 'z', p_z));
  return v_id;
end $$;

-- 9. Подобрать подарок в мире (любой игрок, один раз) ----------
-- Шанс на NFT умножается на буст удачи игрока (он виден ему в профиле).
create or replace function world_claim_drop(p_id uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid(); d world_drops%rowtype; v_banned boolean;
  v_luck int; v_chance numeric;
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  select banned into v_banned from profiles where id = uid;
  if v_banned then raise exception 'Аккаунт заблокирован'; end if;
  select * into d from world_drops where id = p_id for update;
  if not found then raise exception 'Подарок не найден'; end if;
  if d.claimed_by is not null then raise exception 'Подарок уже подобран'; end if;

  v_luck := luck_now(uid);
  v_chance := least(1, d.chance * (1 + v_luck / 100.0));
  update world_drops set claimed_by = uid, claimed_at = now() where id = d.id;
  insert into gift_boxes (user_id, source, nft_key, nft_chance, coins, created_by)
    values (uid, 'world', d.nft_key, v_chance, 0, uid);
  return jsonb_build_object('nft', d.nft_key, 'chance', v_chance, 'luck', v_luck);
end $$;

-- 10. Список активных подарков в мире --------------------------
create or replace function world_list() returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'x', x, 'z', z) order by created_at), '[]'::jsonb)
  from world_drops where claimed_by is null;
$$;

grant execute on function creator_announce(text, int)                          to authenticated;
grant execute on function creator_grant_coins(uuid, int, text)                 to authenticated;
grant execute on function creator_set_luck(uuid, int, int, text)               to authenticated;
grant execute on function creator_world_drop(numeric, numeric, text, numeric)  to authenticated;
grant execute on function world_claim_drop(uuid)                               to authenticated;
grant execute on function world_list()                                         to authenticated;
grant execute on function luck_now(uuid)                                       to authenticated;
