-- ==========================================================
--  QUIK — обновление v10: роли в мессенджере (админ), темы и праздничные события
--  Темы: default, newyear (календарь + подарки), easter (лукошко + дропы),
--  halloween (конфетки + калейдоскоп). Запускать после v9. Можно запускать повторно.
-- ==========================================================

-- 1. Роли: owner / admin / member; темы и стоимость спина
alter table space_members drop constraint if exists space_members_role_check;
alter table space_members add constraint space_members_role_check check (role in ('owner','admin','member'));

alter table spaces add column if not exists theme text not null default 'default';
alter table spaces drop constraint if exists spaces_theme_check;
alter table spaces add constraint spaces_theme_check check (theme in ('default','newyear','easter','halloween'));
alter table spaces add column if not exists kaleido_cost int not null default 3;
alter table spaces drop constraint if exists spaces_kaleido_cost_check;
alter table spaces add constraint spaces_kaleido_cost_check check (kaleido_cost between 1 and 100);

create or replace function is_space_manager(p_space uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from space_members m
                where m.space_id = p_space and m.user_id = auth.uid() and m.role in ('owner','admin'));
$$;
create or replace function require_space_manager(p_space uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_space_manager(p_space) then raise exception 'Это могут делать администраторы мессенджера'; end if;
end $$;
create or replace function require_space_member(p_space uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_space_member(p_space) then raise exception 'Доступно только участникам мессенджера'; end if;
end $$;

-- админы тоже управляют участниками и картинкой, роли меняет только владелец
drop policy if exists "space msgs delete" on space_messages;
create policy "space msgs delete" on space_messages for delete to authenticated
  using (sender_id = auth.uid() or is_space_manager(space_id));

drop policy if exists "space media upload" on storage.objects;
create policy "space media upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'space-media'
    and case when (storage.foldername(name))[2] = 'avatar'
             then is_space_manager(((storage.foldername(name))[1])::uuid)
             else (storage.foldername(name))[2] = 'msg'
                  and is_space_member(((storage.foldername(name))[1])::uuid) end);

create or replace function space_add_member(p_space uuid, p_username text) returns text
language plpgsql security definer set search_path = public as $$
declare tgt profiles%rowtype;
begin
  if not (is_space_manager(p_space) or is_owner()) then raise exception 'Добавлять участников могут администраторы'; end if;
  select * into tgt from profiles where lower(username) = lower(trim(p_username));
  if not found then raise exception 'Пользователь не найден'; end if;
  if tgt.banned then raise exception 'Пользователь заблокирован'; end if;
  insert into space_members (space_id, user_id, role) values (p_space, tgt.id, 'member')
    on conflict (space_id, user_id) do nothing;
  return tgt.username;
end $$;

create or replace function space_remove_member(p_space uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (is_space_manager(p_space) or is_owner()) then raise exception 'Удалять участников могут администраторы'; end if;
  -- владельца нельзя удалить; администратора удаляет только владелец
  delete from space_members m where m.space_id = p_space and m.user_id = p_user and m.role = 'member';
  if not found and (is_space_owner(p_space) or is_owner()) then
    delete from space_members m where m.space_id = p_space and m.user_id = p_user and m.role = 'admin';
  end if;
end $$;

create or replace function set_space_avatar(p_space uuid, p_path text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_space_manager(p_space);
  if p_path is not null and p_path not like p_space::text || '/avatar/%' then
    raise exception 'Недопустимый путь картинки';
  end if;
  update spaces set avatar_path = p_path where id = p_space;
end $$;

-- Владелец назначает/снимает администраторов
create or replace function set_space_role(p_space uuid, p_user uuid, p_role text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (is_space_owner(p_space) or is_owner()) then raise exception 'Роли меняет только владелец мессенджера'; end if;
  if p_role not in ('admin','member') then raise exception 'Недопустимая роль'; end if;
  update space_members set role = p_role where space_id = p_space and user_id = p_user and role <> 'owner';
end $$;

-- Тема и настройки события (только администрация)
create or replace function set_space_theme(p_space uuid, p_theme text, p_kaleido_cost int default null) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_space_manager(p_space);
  if p_theme not in ('default','newyear','easter','halloween') then raise exception 'Неизвестная тема'; end if;
  update spaces set theme = p_theme,
    kaleido_cost = coalesce(p_kaleido_cost, kaleido_cost)
    where id = p_space;
end $$;

-- 2. Кошельки, календарь, лукошко, призы, награды
create table if not exists space_wallets (
  space_id uuid not null references spaces(id) on delete cascade,
  user_id  uuid not null references profiles(id) on delete cascade,
  gifts    int not null default 0 check (gifts >= 0),
  candies  int not null default 0 check (candies >= 0),
  primary key (space_id, user_id)
);
create table if not exists space_advent (
  space_id  uuid not null references spaces(id) on delete cascade,
  user_id   uuid not null references profiles(id) on delete cascade,
  day       int not null check (day between 1 and 24),
  opened_at timestamptz not null default now(),
  primary key (space_id, user_id, day)
);
create table if not exists space_eggs (
  id         uuid primary key default gen_random_uuid(),
  space_id   uuid not null references spaces(id) on delete cascade,
  name       text not null check (char_length(name) between 1 and 40),
  prize      text not null check (char_length(prize) between 1 and 80),
  created_at timestamptz not null default now()
);
create table if not exists space_prizes (
  id         uuid primary key default gen_random_uuid(),
  space_id   uuid not null references spaces(id) on delete cascade,
  name       text not null check (char_length(name) between 1 and 80),
  weight     int not null check (weight between 1 and 100),
  created_at timestamptz not null default now()
);
create table if not exists space_rewards (
  id         uuid primary key default gen_random_uuid(),
  space_id   uuid not null references spaces(id) on delete cascade,
  user_id    uuid not null references profiles(id) on delete cascade,
  title      text not null check (char_length(title) between 1 and 120),
  kind       text not null check (kind in ('advent','egg','kaleido','gifts','candies')),
  created_at timestamptz not null default now()
);
create index if not exists space_rewards_idx on space_rewards (space_id, user_id, created_at);

alter table space_wallets enable row level security;
alter table space_advent  enable row level security;
alter table space_eggs    enable row level security;
alter table space_prizes  enable row level security;
alter table space_rewards enable row level security;

drop policy if exists "wallets read"  on space_wallets;
drop policy if exists "advent read"   on space_advent;
drop policy if exists "eggs read"     on space_eggs;
drop policy if exists "prizes read"   on space_prizes;
drop policy if exists "rewards read"  on space_rewards;
create policy "wallets read" on space_wallets for select to authenticated using (is_space_member(space_id));
create policy "advent read"  on space_advent  for select to authenticated using (user_id = auth.uid() and is_space_member(space_id));
create policy "eggs read"    on space_eggs    for select to authenticated using (is_space_member(space_id));
create policy "prizes read"  on space_prizes  for select to authenticated using (is_space_member(space_id));
create policy "rewards read" on space_rewards for select to authenticated using (is_space_member(space_id));
-- записи только через функции ниже

-- Выдать подарки (gifts) или конфетки (candies): всем участникам или одному
create or replace function grant_space_currency(p_space uuid, p_user uuid, p_kind text, p_count int) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  perform require_space_manager(p_space);
  if p_kind not in ('gifts','candies') then raise exception 'Неизвестный тип'; end if;
  if p_count is null or p_count < 1 or p_count > 100 then raise exception 'Количество от 1 до 100'; end if;
  insert into space_wallets (space_id, user_id, gifts, candies)
  select p_space, m.user_id,
         case when p_kind = 'gifts' then p_count else 0 end,
         case when p_kind = 'candies' then p_count else 0 end
  from space_members m
  where m.space_id = p_space and (p_user is null or m.user_id = p_user)
  on conflict (space_id, user_id) do update
    set gifts = space_wallets.gifts + excluded.gifts,
        candies = space_wallets.candies + excluded.candies;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Пользователь не участник мессенджера'; end if;
  insert into space_rewards (space_id, user_id, title, kind)
  select p_space, m.user_id,
         case when p_kind = 'gifts' then '🎁 Подарков: +' || p_count else '🍬 Конфеток: +' || p_count end,
         p_kind
  from space_members m
  where m.space_id = p_space and (p_user is null or m.user_id = p_user);
  return n;
end $$;

-- Новый год: открыть следующий день календаря за подарок (только по порядку)
create or replace function open_advent_day(p_space uuid, p_day int) returns int
language plpgsql security definer set search_path = public as $$
declare last int;
begin
  perform require_space_member(p_space);
  if (select theme from spaces where id = p_space) <> 'newyear' then raise exception 'Календарь доступен в новогодней теме'; end if;
  if p_day is null or p_day < 1 or p_day > 24 then raise exception 'День от 1 до 24'; end if;
  select coalesce(max(day), 0) into last from space_advent where space_id = p_space and user_id = auth.uid();
  if p_day <> last + 1 then raise exception 'Открывать можно по порядку: сейчас день %', last + 1; end if;
  update space_wallets set gifts = gifts - 1
    where space_id = p_space and user_id = auth.uid() and gifts >= 1;
  if not found then raise exception 'Нужен подарок. Попросите администратора его выдать'; end if;
  insert into space_advent (space_id, user_id, day) values (p_space, auth.uid(), p_day);
  insert into space_rewards (space_id, user_id, title, kind)
    values (p_space, auth.uid(), '🎄 День ' || p_day || ' открыт', 'advent');
  return p_day;
end $$;

-- Пасха: яйца в лукошко (админ)
create or replace function add_space_egg(p_space uuid, p_name text, p_prize text) returns uuid
language plpgsql security definer set search_path = public as $$
declare eid uuid;
begin
  perform require_space_manager(p_space);
  insert into space_eggs (space_id, name, prize) values (p_space, trim(p_name), trim(p_prize))
    returning id into eid;
  return eid;
end $$;

create or replace function remove_space_egg(p_space uuid, p_egg uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_space_manager(p_space);
  delete from space_eggs where id = p_egg and space_id = p_space;
end $$;

-- Дроп из яйца: приз получают все участники (или один), тема становится пасхальной
create or replace function drop_space_egg(p_space uuid, p_egg uuid, p_user uuid) returns text
language plpgsql security definer set search_path = public as $$
declare e space_eggs%rowtype; n int;
begin
  perform require_space_manager(p_space);
  select * into e from space_eggs where id = p_egg and space_id = p_space;
  if not found then raise exception 'Яйцо не найдено в лукошке'; end if;
  insert into space_rewards (space_id, user_id, title, kind)
  select p_space, m.user_id, '🥚 ' || e.name || ': ' || e.prize, 'egg'
  from space_members m where m.space_id = p_space and (p_user is null or m.user_id = p_user);
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Пользователь не участник мессенджера'; end if;
  delete from space_eggs where id = p_egg;
  update spaces set theme = 'easter' where id = p_space;
  return e.prize;
end $$;

-- Хэллоуин: призы для калейдоскопа с весами (админ)
create or replace function add_space_prize(p_space uuid, p_name text, p_weight int) returns uuid
language plpgsql security definer set search_path = public as $$
declare pid uuid;
begin
  perform require_space_manager(p_space);
  insert into space_prizes (space_id, name, weight) values (p_space, trim(p_name), p_weight) returning id into pid;
  return pid;
end $$;

create or replace function remove_space_prize(p_space uuid, p_prize uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require_space_manager(p_space);
  delete from space_prizes where id = p_prize and space_id = p_space;
end $$;

-- Крутить калейдоскоп за конфетки: случайный приз с учётом весов
create or replace function spin_kaleido(p_space uuid) returns text
language plpgsql security definer set search_path = public as $$
declare cost int; prize text;
begin
  perform require_space_member(p_space);
  select kaleido_cost into cost from spaces where id = p_space;
  if (select theme from spaces where id = p_space) <> 'halloween' then raise exception 'Калейдоскоп доступен в хэллоуинской теме'; end if;
  select name into prize from space_prizes where space_id = p_space order by -ln(1 - random()) / weight limit 1;
  if prize is null then raise exception 'Призов пока нет. Администратор их добавит'; end if;
  update space_wallets set candies = candies - cost
    where space_id = p_space and user_id = auth.uid() and candies >= cost;
  if not found then raise exception 'Не хватает конфеток: нужно %', cost; end if;
  insert into space_rewards (space_id, user_id, title, kind)
    values (p_space, auth.uid(), '🎃 ' || prize, 'kaleido');
  return prize;
end $$;

-- 3. Права на функции
do $$
declare f text;
begin
  for f in select unnest(array[
    'is_space_manager(uuid)','require_space_manager(uuid)','require_space_member(uuid)',
    'set_space_role(uuid,uuid,text)','set_space_theme(uuid,text,int)',
    'grant_space_currency(uuid,uuid,text,int)','open_advent_day(uuid,int)',
    'add_space_egg(uuid,text,text)','remove_space_egg(uuid,uuid)','drop_space_egg(uuid,uuid,uuid)',
    'add_space_prize(uuid,text,int)','remove_space_prize(uuid,uuid)','spin_kaleido(uuid)'])
  loop
    execute format('revoke all on function %s from public, anon', f);
  end loop;
end $$;
grant execute on function set_space_role(uuid,uuid,text)          to authenticated;
grant execute on function set_space_theme(uuid,text,int)          to authenticated;
grant execute on function grant_space_currency(uuid,uuid,text,int) to authenticated;
grant execute on function open_advent_day(uuid,int)               to authenticated;
grant execute on function add_space_egg(uuid,text,text)           to authenticated;
grant execute on function remove_space_egg(uuid,uuid)             to authenticated;
grant execute on function drop_space_egg(uuid,uuid,uuid)          to authenticated;
grant execute on function add_space_prize(uuid,text,int)          to authenticated;
grant execute on function remove_space_prize(uuid,uuid)           to authenticated;
grant execute on function spin_kaleido(uuid)                      to authenticated;

-- 4. Realtime
do $$ begin
  alter publication supabase_realtime add table space_wallets, space_rewards, space_eggs;
exception when duplicate_object then null; end $$;
