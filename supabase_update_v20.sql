-- ==========================================================
--  QUIK — обновление v20
--  Роль «Создатель» (выдаётся только командой в SQL),
--  свои роли и разрешения для всех ролей, управление лидербордом,
--  NFT, подарками и дополнительными роллами.
--  Запускать после v19. Повторный запуск безопасен.
-- ==========================================================

-- 1. РОЛЬ «СОЗДАТЕЛЬ» ------------------------------------------------
alter table profiles drop constraint if exists profiles_role_check;
alter table profiles add constraint profiles_role_check
  check (role in ('user','moderator','admin','owner','main_owner','creator'));

create or replace function is_creator() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from profiles where id = auth.uid() and role = 'creator');
$$;

create or replace function is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from profiles where id = auth.uid() and role in ('owner','main_owner','creator'));
$$;
create or replace function is_admin_or_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from profiles where id = auth.uid() and role in ('owner','main_owner','creator','admin'));
$$;
create or replace function is_support_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from profiles where id = auth.uid() and role in ('owner','main_owner','creator','admin','moderator'));
$$;
create or replace function is_courier() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from profiles where id = auth.uid() and role in ('owner','main_owner','creator','admin') and banned = false);
$$;

-- 2. РАЗРЕШЕНИЯ ---------------------------------------------------------
-- Список разрешений. Создатель имеет все.
create table if not exists app_roles (
  key        text primary key check (key ~ '^[a-z][a-z0-9_]{1,19}$'),
  title      text not null check (char_length(title) between 1 and 40),
  emoji      text not null default '🏷️' check (char_length(emoji) between 1 and 8),
  color      text not null default '#8f7bff' check (color ~ '^#[0-9a-fA-F]{6}$'),
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists role_perms (
  role_key text not null,
  perm     text not null check (perm in ('panel','users.ban','users.roles','gifts.send','nft.manage','leaderboard.manage','rolls.grant','theme.set')),
  allowed  boolean not null default true,
  primary key (role_key, perm)
);

create table if not exists user_app_roles (
  user_id  uuid not null references profiles(id) on delete cascade,
  role_key text not null references app_roles(key) on delete cascade,
  primary key (user_id, role_key)
);

alter table app_roles enable row level security;
alter table role_perms enable row level security;
alter table user_app_roles enable row level security;
-- читать и менять только через функции ниже

-- Стандартные разрешения (как было до v20)
insert into role_perms (role_key, perm) values
  ('owner','panel'),('owner','users.ban'),('owner','users.roles'),('owner','gifts.send'),('owner','nft.manage'),('owner','leaderboard.manage'),('owner','rolls.grant'),
  ('main_owner','panel'),('main_owner','users.ban'),('main_owner','users.roles'),('main_owner','gifts.send'),('main_owner','nft.manage'),('main_owner','leaderboard.manage'),('main_owner','rolls.grant'),('main_owner','theme.set'),
  ('admin','panel'),('admin','users.ban')
on conflict do nothing;

-- Есть ли у текущего пользователя разрешение (создатель — всегда да)
create or replace function has_perm(p_perm text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare uid uuid := auth.uid(); v_role text;
begin
  if uid is null then return false; end if;
  select role into v_role from profiles where id = uid and banned = false;
  if not found then return false; end if;
  if v_role = 'creator' then return true; end if;
  if exists(select 1 from role_perms where role_key = v_role and perm = p_perm and allowed) then return true; end if;
  return exists(select 1 from user_app_roles u join role_perms rp on rp.role_key = u.role_key
                where u.user_id = uid and rp.perm = p_perm and rp.allowed);
end $$;

-- Свои разрешения (для интерфейса)
create or replace function my_perms() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare uid uuid := auth.uid(); v_role text; v_perms jsonb;
begin
  if uid is null then return jsonb_build_object('role', null, 'perms', '[]'::jsonb); end if;
  select role into v_role from profiles where id = uid;
  select coalesce(jsonb_agg(p), '[]'::jsonb) into v_perms
    from unnest(array['panel','users.ban','users.roles','gifts.send','nft.manage','leaderboard.manage','rolls.grant','theme.set']) p
    where has_perm(p);
  return jsonb_build_object('role', v_role, 'perms', v_perms);
end $$;

-- 3. ФУНКЦИИ СОЗДАТЕЛЯ ----------------------------------------------------
create or replace function creator_create_role(p_key text, p_title text, p_emoji text, p_color text) returns text
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); v_key text := lower(trim(p_key));
begin
  if not is_creator() then raise exception 'Роли создаёт только Создатель'; end if;
  if v_key in ('user','moderator','admin','owner','main_owner','creator') then raise exception 'Такая роль уже есть'; end if;
  if v_key !~ '^[a-z][a-z0-9_]{1,19}$' then raise exception 'Ключ: латиница, цифры и _, от 2 до 20 символов'; end if;
  insert into app_roles (key, title, emoji, color, created_by)
    values (v_key, trim(p_title), coalesce(nullif(trim(p_emoji), ''), '🏷️'), coalesce(p_color, '#8f7bff'), uid);
  return v_key;
end $$;

create or replace function creator_delete_role(p_key text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_creator() then raise exception 'Роли удаляет только Создатель'; end if;
  delete from role_perms where role_key = p_key;
  delete from app_roles where key = p_key;
  if not found then raise exception 'Роль не найдена'; end if;
end $$;

create or replace function creator_set_role_perm(p_role text, p_perm text, p_allowed boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_creator() then raise exception 'Разрешения настраивает только Создатель'; end if;
  if p_role not in ('user','moderator','admin','owner','main_owner')
     and not exists(select 1 from app_roles where key = p_role) then
    raise exception 'Нет такой роли';
  end if;
  if p_perm not in ('panel','users.ban','users.roles','gifts.send','nft.manage','leaderboard.manage','rolls.grant','theme.set') then
    raise exception 'Нет такого разрешения';
  end if;
  insert into role_perms (role_key, perm, allowed) values (p_role, p_perm, coalesce(p_allowed, false))
    on conflict (role_key, perm) do update set allowed = excluded.allowed;
end $$;

-- Выдать или забрать свою роль у пользователя (по логину)
create or replace function creator_assign_role(p_username text, p_role text, p_on boolean) returns text
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not is_creator() then raise exception 'Роли выдаёт только Создатель'; end if;
  select id into v_id from profiles where lower(username) = lower(trim(p_username));
  if v_id is null then raise exception 'Пользователь не найден'; end if;
  if not exists(select 1 from app_roles where key = p_role) then raise exception 'Нет такой роли'; end if;
  if p_on then
    insert into user_app_roles (user_id, role_key) values (v_id, p_role) on conflict do nothing;
  else
    delete from user_app_roles where user_id = v_id and role_key = p_role;
  end if;
  return p_username;
end $$;

-- Всё для экрана создателя: роли, разрешения, назначения
create or replace function creator_overview() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare v_roles jsonb; v_matrix jsonb;
begin
  if not is_creator() then raise exception 'Доступно только Создателю'; end if;
  select jsonb_agg(jsonb_build_object('key', k, 'title', t, 'emoji', e, 'color', c, 'builtin', b) order by b desc, k)
    into v_roles
    from (
      select 'user' k, 'Пользователь' t, '👤' e, '#8a8fa3' c, true b
      union all select 'moderator','Модератор','🎧','#20b2aa',true
      union all select 'admin','Администратор','🛡️','#3aa0ff',true
      union all select 'owner','Владелец','👑','#f5b82e',true
      union all select 'main_owner','Главный Овнер','💎','#ff5fa2',true
      union all select key, title, emoji, color, false from app_roles
    ) x;
  select coalesce(jsonb_agg(jsonb_build_object('role', role_key, 'perm', perm, 'allowed', allowed)), '[]'::jsonb)
    into v_matrix from role_perms;
  return jsonb_build_object(
    'roles', coalesce(v_roles, '[]'::jsonb),
    'matrix', v_matrix,
    'assignments', coalesce((select jsonb_agg(jsonb_build_object('username', p.username, 'role', u.role_key))
                             from user_app_roles u join profiles p on p.id = u.user_id), '[]'::jsonb));
end $$;

-- 4. УПРАВЛЕНИЕ ЛЮДЬМИ: роли и бан по разрешениям ------------------------------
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
      if not has_perm('users.roles') then raise exception 'Менять роль нельзя без разрешения'; end if;
      if new.role in ('creator') or old.role = 'creator' then
        raise exception 'Роль Создателя выдаётся только командой в SQL';
      end if;
      if new.role = 'main_owner' then raise exception 'Главного овнера назначает только SQL'; end if;
      if old.role = 'main_owner' and actor not in ('main_owner','creator') then
        raise exception 'Главного овнера может менять только он сам или Создатель';
      end if;
    end if;
    insert into audit_log (actor_id, target_id, action, value)
      values (auth.uid(), old.id, 'role', new.role);
  end if;

  if new.banned is distinct from old.banned then
    if auth.uid() is not null then
      if not has_perm('users.ban') then raise exception 'Банить может только администрация'; end if;
      if actor = 'admin' and old.role in ('owner','main_owner','creator','admin') then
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

-- 5. NFT: создание (по разрешению nft.manage) ---------------------------------
create or replace function create_nft_item(p_key text, p_title text, p_chance numeric, p_max int) returns text
language plpgsql security definer set search_path = public as $$
declare v_key text := lower(trim(p_key));
begin
  if not has_perm('nft.manage') then raise exception 'Нет разрешения на создание NFT'; end if;
  if v_key !~ '^[a-z][a-z0-9_]{1,29}$' then raise exception 'Ключ NFT: латиница, цифры и _'; end if;
  if char_length(trim(p_title)) < 1 then raise exception 'Укажите название'; end if;
  if p_chance is null or p_chance < 0 or p_chance > 1 then raise exception 'Шанс от 0 до 100%%'; end if;
  if p_max is not null and p_max < 1 then raise exception 'Лимит тиража от 1'; end if;
  insert into nft_items (key, title, drop_chance, max_supply) values (v_key, trim(p_title), p_chance, p_max);
  insert into audit_log (actor_id, target_id, action, value) values (auth.uid(), null, 'nft', v_key);
  return v_key;
end $$;

-- 6. ПОДАРКИ: отправка по разрешению gifts.send -------------------------------
create or replace function owner_send_gift(p_username text, p_count int, p_nft text, p_chance numeric, p_coins int)
returns int language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); n int := 0;
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  if not has_perm('gifts.send') then raise exception 'Нет разрешения отправлять подарки'; end if;
  if p_count is null or p_count < 1 or p_count > 10 then raise exception 'Количество подарков от 1 до 10'; end if;
  if not exists(select 1 from nft_items where key = p_nft) then raise exception 'Неизвестный NFT'; end if;
  if p_chance is null or p_chance < 0 or p_chance > 1 then raise exception 'Шанс от 0 до 100%%'; end if;
  if p_coins is null or p_coins < 0 or p_coins > 1000 then raise exception 'Монет от 0 до 1000'; end if;

  if p_username is null or trim(p_username) = '' then
    insert into gift_boxes (user_id, source, nft_key, nft_chance, coins, created_by)
      select p.id, 'owner', p_nft, p_chance, p_coins, uid
      from profiles p cross join generate_series(1, p_count) where p.banned = false;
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

-- 7. ЛИДЕРБОРД И РОЛЛЫ (распаковки) -------------------------------------------
create table if not exists ny_bonus (
  user_id uuid primary key references profiles(id) on delete cascade,
  rolls   int not null default 0 check (rolls >= 0)
);
alter table ny_bonus enable row level security;

-- Дополнительные роллы: выдать N распаковок сверх дневного лимита
create or replace function grant_rolls(p_username text, p_count int) returns int
language plpgsql security definer set search_path = public as $$
declare v_id uuid; v_total int;
begin
  if not has_perm('rolls.grant') then raise exception 'Нет разрешения выдавать роллы'; end if;
  if p_count is null or p_count < 1 or p_count > 500 then raise exception 'Роллов от 1 до 500'; end if;
  select id into v_id from profiles where lower(username) = lower(trim(p_username));
  if v_id is null then raise exception 'Пользователь не найден'; end if;
  insert into ny_bonus (user_id, rolls) values (v_id, p_count)
    on conflict (user_id) do update set rolls = ny_bonus.rolls + excluded.rolls
    returning rolls into v_total;
  insert into audit_log (actor_id, target_id, action, value) values (auth.uid(), v_id, 'rolls', '+' || p_count);
  return v_total;
end $$;

-- Распаковать стикер: сначала дневной лимит, потом дополнительные роллы
create or replace function ny_unwrap() returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid(); v_part int := ny_part(); v_active boolean := ny_is_active();
  v_today date := app_today(); v_types int; v_limit int; v_used int; v_bonus_left int;
  v_s int; v_c int; v_combo text := null; v_gift jsonb := null;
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

  return jsonb_build_object('sticker', v_s, 'count', v_c, 'combo', v_combo, 'gift', v_gift,
    'left', greatest(v_limit - v_used - 1, 0) , 'bonus', v_bonus_left);
end $$;

-- Расписание лидерборда (даты части 2 и заморозки)
create or replace function set_ny_schedule(p_part2 date, p_freeze date) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not has_perm('leaderboard.manage') then raise exception 'Нет разрешения управлять лидербордом'; end if;
  if p_part2 is null or p_freeze is null or p_freeze < p_part2 then raise exception 'Заморозка не раньше части 2'; end if;
  update app_settings set value = p_part2::text, updated_at = now() where key = 'ny_part2_start';
  update app_settings set value = p_freeze::text, updated_at = now() where key = 'ny_freeze';
  insert into audit_log (actor_id, target_id, action, value) values (auth.uid(), null, 'ny_schedule', p_part2::text || ' / ' || p_freeze::text);
end $$;

-- Обнулить лидерборд новогодней игры
create or replace function reset_ny_leaderboard() returns void
language plpgsql security definer set search_path = public as $$
begin
  if not has_perm('leaderboard.manage') then raise exception 'Нет разрешения управлять лидербордом'; end if;
  delete from ny_stats;
  insert into audit_log (actor_id, target_id, action, value) values (auth.uid(), null, 'ny_reset', 'лидерборд');
end $$;

-- Состояние игры: вместе с дополнительными роллами
create or replace function ny_state() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  uid uuid := auth.uid(); v_part int := ny_part(); v_today date := app_today();
  v_used int; v_limit int; v_counts jsonb; v_gifts int; v_coins int; v_bonus int;
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  v_limit := case when v_part = 1 then 60 else 100 end;
  select coalesce((select unwraps from ny_daily where user_id = uid and day = v_today), 0) into v_used;
  select coalesce(jsonb_object_agg(sticker, cnt), '{}'::jsonb) into v_counts
    from ny_counts where user_id = uid and part = v_part and cnt > 0;
  select coalesce(sum(gifts), 0)::int into v_gifts from ny_stats where user_id = uid;
  select coins into v_coins from profiles where id = uid;
  select coalesce((select rolls from ny_bonus where user_id = uid), 0) into v_bonus;
  return jsonb_build_object(
    'part', v_part,
    'types', case when v_part = 1 then 6 else 12 end,
    'active', ny_is_active(),
    'freeze', (select value from app_settings where key = 'ny_freeze'),
    'part2_start', (select value from app_settings where key = 'ny_part2_start'),
    'today', v_today,
    'counts', v_counts,
    'gifts', v_gifts,
    'unwraps_left', greatest(v_limit - v_used, 0) + v_bonus,
    'bonus', v_bonus,
    'limit', v_limit,
    'coins', v_coins);
end $$;

-- 8. ПРАВА ------------------------------------------------------------------
revoke all on function has_perm(text)                             from public, anon;
revoke all on function my_perms()                                 from public, anon;
revoke all on function creator_create_role(text, text, text, text) from public, anon;
revoke all on function creator_delete_role(text)                  from public, anon;
revoke all on function creator_set_role_perm(text, text, boolean) from public, anon;
revoke all on function creator_assign_role(text, text, boolean)   from public, anon;
revoke all on function creator_overview()                         from public, anon;
revoke all on function create_nft_item(text, text, numeric, int)  from public, anon;
revoke all on function grant_rolls(text, int)                     from public, anon;
revoke all on function set_ny_schedule(date, date)                from public, anon;
revoke all on function reset_ny_leaderboard()                     from public, anon;
revoke all on function owner_send_gift(text, int, text, numeric, int) from public, anon;

grant execute on function has_perm(text)                              to authenticated;
grant execute on function my_perms()                                  to authenticated;
grant execute on function creator_create_role(text, text, text, text) to authenticated;
grant execute on function creator_delete_role(text)                   to authenticated;
grant execute on function creator_set_role_perm(text, text, boolean)  to authenticated;
grant execute on function creator_assign_role(text, text, boolean)    to authenticated;
grant execute on function creator_overview()                          to authenticated;
grant execute on function create_nft_item(text, text, numeric, int)   to authenticated;
grant execute on function grant_rolls(text, int)                      to authenticated;
grant execute on function set_ny_schedule(date, date)                 to authenticated;
grant execute on function reset_ny_leaderboard()                      to authenticated;
grant execute on function owner_send_gift(text, int, text, numeric, int) to authenticated;

-- ==========================================================
-- Роль «Создатель» выдаётся только командой (SQL Editor), из приложения её не выдать:
--   update profiles set role = 'creator' where lower(username) = 'логин';
-- ==========================================================
