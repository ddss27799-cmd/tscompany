-- ==========================================================
--  QUIK — обновление v6: мессенджеры («название.quick») и вход через Quik для сторонних сайтов
--  Запускать после v5. Можно запускать повторно. Существующие данные не трогаются.
-- ==========================================================

-- 0. Хэш для секретов и одноразовых кодов (в базе хранится только хэш)
create or replace function quik_hash(t text) returns text
language sql immutable as $$ select encode(sha256(convert_to(t, 'UTF8')), 'hex') $$;

-- ==========================================================
-- 1. МЕССЕНДЖЕРЫ
--    Создаёт только владелец Quik. Внутри мессенджера есть свой владелец (овнерка),
--    он добавляет участников. Вход только через аккаунт Quik, отдельного пароля нет.
--    Владелец Quik не читает переписку мессенджеров (только видит список и может удалить).
-- ==========================================================
create table if not exists spaces (
  id         uuid primary key default gen_random_uuid(),
  slug       text not null unique check (slug ~ '^[a-z0-9][a-z0-9-]{2,29}$'),
  name       text not null check (char_length(name) between 2 and 40),
  owner_id   uuid not null references profiles(id) on delete cascade,
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists space_members (
  space_id  uuid not null references spaces(id) on delete cascade,
  user_id   uuid not null references profiles(id) on delete cascade,
  role      text not null default 'member' check (role in ('owner','member')),
  joined_at timestamptz not null default now(),
  primary key (space_id, user_id)
);

create table if not exists space_messages (
  id         uuid primary key default gen_random_uuid(),
  space_id   uuid not null references spaces(id) on delete cascade,
  sender_id  uuid references profiles(id) on delete set null,
  body       text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists space_msg_idx on space_messages (space_id, created_at);

alter table spaces         enable row level security;
alter table space_members  enable row level security;
alter table space_messages enable row level security;

-- проверки участия (security definer, чтобы не было рекурсии в политиках)
create or replace function is_space_member(p_space uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from space_members m join profiles p on p.id = m.user_id
                where m.space_id = p_space and m.user_id = auth.uid() and p.banned = false);
$$;

create or replace function is_space_owner(p_space uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from space_members m
                where m.space_id = p_space and m.user_id = auth.uid() and m.role = 'owner');
$$;

drop policy if exists "spaces read"          on spaces;
drop policy if exists "space members read"   on space_members;
drop policy if exists "space msgs read"      on space_messages;
drop policy if exists "space msgs write"     on space_messages;
drop policy if exists "space msgs delete"    on space_messages;

create policy "spaces read" on spaces for select to authenticated
  using (is_space_member(id) or is_owner());
create policy "space members read" on space_members for select to authenticated
  using (is_space_member(space_id));
create policy "space msgs read" on space_messages for select to authenticated
  using (is_space_member(space_id));
create policy "space msgs write" on space_messages for insert to authenticated
  with check (sender_id = auth.uid() and is_space_member(space_id));
create policy "space msgs delete" on space_messages for delete to authenticated
  using (sender_id = auth.uid() or is_space_owner(space_id));
-- записи в spaces и space_members идут только через функции ниже

-- Создать мессенджер (только владелец Quik): название, адрес и логин владельца мессенджера
create or replace function create_space(p_name text, p_slug text, p_owner_username text) returns uuid
language plpgsql security definer set search_path = public as $$
declare sid uuid; oid uuid; s text := lower(trim(p_slug));
begin
  if not is_owner() then raise exception 'Создавать мессенджеры может только владелец Quik'; end if;
  if s !~ '^[a-z0-9][a-z0-9-]{2,29}$' then raise exception 'Адрес: 3–30 латинских букв, цифр или дефис'; end if;
  if s in ('index','support','owner','reset','dino','events','space','connect','apps','admin','api','quik') then
    raise exception 'Этот адрес занят системой';
  end if;
  if char_length(trim(p_name)) < 2 then raise exception 'Название минимум 2 символа'; end if;
  select id into oid from profiles where lower(username) = lower(trim(p_owner_username));
  if oid is null then raise exception 'Пользователь с таким логином не найден'; end if;
  insert into spaces (slug, name, owner_id, created_by)
    values (s, trim(p_name), oid, auth.uid()) returning id into sid;
  insert into space_members (space_id, user_id, role) values (sid, oid, 'owner');
  return sid;
end $$;

-- Удалить мессенджер вместе с перепиской (только владелец Quik)
create or replace function delete_space(p_space uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_owner() then raise exception 'Удалять мессенджеры может только владелец Quik'; end if;
  delete from spaces where id = p_space;
end $$;

-- Владелец мессенджера добавляет участника по логину (владелец Quik тоже может)
create or replace function space_add_member(p_space uuid, p_username text) returns text
language plpgsql security definer set search_path = public as $$
declare tgt profiles%rowtype;
begin
  if not (is_space_owner(p_space) or is_owner()) then
    raise exception 'Добавлять участников может владелец мессенджера';
  end if;
  select * into tgt from profiles where lower(username) = lower(trim(p_username));
  if not found then raise exception 'Пользователь не найден'; end if;
  if tgt.banned then raise exception 'Пользователь заблокирован'; end if;
  insert into space_members (space_id, user_id, role) values (p_space, tgt.id, 'member')
    on conflict (space_id, user_id) do nothing;
  return tgt.username;
end $$;

-- Удалить участника (владельца мессенджера удалить нельзя)
create or replace function space_remove_member(p_space uuid, p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not (is_space_owner(p_space) or is_owner()) then
    raise exception 'Удалять участников может владелец мессенджера';
  end if;
  delete from space_members where space_id = p_space and user_id = p_user and role <> 'owner';
end $$;

-- Открыть страницу мессенджера по адресу: отдаёт только название и адрес (без переписки)
create or replace function resolve_space(p_slug text) returns table (id uuid, name text, slug text)
language sql stable security definer set search_path = public as $$
  select s.id, s.name, s.slug from spaces s where s.slug = lower(trim(p_slug));
$$;

-- ==========================================================
-- 2. ВХОД ЧЕРЕЗ QUIK ДЛЯ СТОРОННИХ САЙТОВ
--    Сайт регистрирует приложение (получает client_id и секрет).
--    Пользователь нажимает «Войти через Quik», подтверждает вход, сайт получает
--    одноразовый код (живёт 2 минуты) и меняет его на логин и имя через свой сервер
--    с секретом. Пароль Quik сайту не передаётся никогда.
-- ==========================================================
create table if not exists quik_apps (
  id           uuid primary key default gen_random_uuid(),
  owner_id     uuid not null references profiles(id) on delete cascade,
  name         text not null check (char_length(name) between 2 and 60),
  redirect_uri text not null check (char_length(redirect_uri) <= 300),
  secret_hash  text not null,
  created_at   timestamptz not null default now()
);

create table if not exists quik_auth_codes (
  code_hash  text primary key,
  app_id     uuid not null references quik_apps(id) on delete cascade,
  user_id    uuid not null references profiles(id) on delete cascade,
  expires_at timestamptz not null,
  used       boolean not null default false
);

alter table quik_apps       enable row level security;
alter table quik_auth_codes enable row level security;

drop policy if exists "apps own read"   on quik_apps;
drop policy if exists "apps own delete" on quik_apps;
create policy "apps own read" on quik_apps for select to authenticated
  using (owner_id = auth.uid());
create policy "apps own delete" on quik_apps for delete to authenticated
  using (owner_id = auth.uid());
-- quik_auth_codes без политик: доступ только через функции

-- Зарегистрировать приложение (до 5 на аккаунт). Секрет показывается один раз.
create or replace function create_quik_app(p_name text, p_redirect text)
returns table (client_id uuid, client_secret text)
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); s text; nid uuid;
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  if exists(select 1 from profiles where id = uid and banned) then raise exception 'Аккаунт заблокирован'; end if;
  if (select count(*) from quik_apps where owner_id = uid) >= 5 then
    raise exception 'Не больше 5 приложений на аккаунт';
  end if;
  if char_length(trim(p_name)) < 2 or char_length(trim(p_name)) > 60 then
    raise exception 'Название от 2 до 60 символов';
  end if;
  if p_redirect !~ '^https://[^[:space:]]+$' and p_redirect !~ '^http://localhost(:[0-9]+)?(/[^[:space:]]*)?$' then
    raise exception 'Адрес возврата должен начинаться с https://';
  end if;
  s := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into quik_apps (owner_id, name, redirect_uri, secret_hash)
    values (uid, trim(p_name), p_redirect, quik_hash(s)) returning id into nid;
  return query select nid, s;
end $$;

-- Новый секрет для своего приложения (старый перестаёт работать)
create or replace function rotate_quik_secret(p_client uuid) returns text
language plpgsql security definer set search_path = public as $$
declare s text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if not exists(select 1 from quik_apps where id = p_client and owner_id = auth.uid()) then
    raise exception 'Нет доступа к приложению';
  end if;
  update quik_apps set secret_hash = quik_hash(s) where id = p_client;
  return s;
end $$;

-- Данные приложения для страницы согласия (название и адрес возврата; секрет не отдаём)
create or replace function quik_app_info(p_client uuid) returns table (name text, redirect_uri text)
language sql stable security definer set search_path = public as $$
  select a.name, a.redirect_uri from quik_apps a where a.id = p_client;
$$;

-- Пользователь подтвердил ввход: выдаём одноразовый код (2 минуты)
create or replace function approve_quik_login(p_client uuid) returns text
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); c text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  if exists(select 1 from profiles where id = uid and banned) then raise exception 'Аккаунт заблокирован'; end if;
  if not exists(select 1 from quik_apps where id = p_client) then raise exception 'Приложение не найдено'; end if;
  delete from quik_auth_codes where expires_at < now() - interval '1 day';
  insert into quik_auth_codes (code_hash, app_id, user_id, expires_at)
    values (quik_hash(c), p_client, uid, now() + interval '2 minutes');
  return c;
end $$;

-- Сервер сайта меняет код на данные пользователя. Нужны client_id и секрет.
create or replace function quik_verify_code(p_client uuid, p_secret text, p_code text)
returns table (user_id uuid, username text, display_name text, avatar text)
language plpgsql security definer set search_path = public as $$
declare a quik_apps%rowtype; uid uuid;
begin
  select * into a from quik_apps where quik_apps.id = p_client;
  if not found or a.secret_hash <> quik_hash(p_secret) then
    raise exception 'Неверные данные приложения';
  end if;
  update quik_auth_codes c set used = true
    where c.code_hash = quik_hash(p_code) and c.app_id = p_client
      and c.used = false and c.expires_at > now()
    returning c.user_id into uid;
  if uid is null then raise exception 'Код недействителен или истёк'; end if;
  return query select p.id, p.username, p.display_name, p.avatar
    from profiles p where p.id = uid and p.banned = false;
end $$;

-- ==========================================================
-- 3. Права на функции: снаружи вызываются только нужные
-- ==========================================================
revoke all on function create_space(text,text,text)      from public, anon;
revoke all on function delete_space(uuid)                from public, anon;
revoke all on function space_add_member(uuid,text)       from public, anon;
revoke all on function space_remove_member(uuid,uuid)    from public, anon;
revoke all on function create_quik_app(text,text)        from public, anon;
revoke all on function rotate_quik_secret(uuid)          from public, anon;
revoke all on function approve_quik_login(uuid)          from public, anon;
revoke all on function is_space_member(uuid)             from public, anon;
revoke all on function is_space_owner(uuid)              from public, anon;

grant execute on function create_space(text,text,text)   to authenticated;
grant execute on function delete_space(uuid)             to authenticated;
grant execute on function space_add_member(uuid,text)    to authenticated;
grant execute on function space_remove_member(uuid,uuid) to authenticated;
grant execute on function create_quik_app(text,text)     to authenticated;
grant execute on function rotate_quik_secret(uuid)       to authenticated;
grant execute on function approve_quik_login(uuid)       to authenticated;

-- публичные (без секретов): страница мессенджера, сведения о приложении, обмен кода
revoke all on function resolve_space(text)               from public;
revoke all on function quik_app_info(uuid)               from public;
revoke all on function quik_verify_code(uuid,text,text)  from public;
grant execute on function resolve_space(text)            to anon, authenticated;
grant execute on function quik_app_info(uuid)            to anon, authenticated;
grant execute on function quik_verify_code(uuid,text,text) to anon, authenticated;

-- 4. Realtime для мессенджеров
do $$ begin
  alter publication supabase_realtime add table spaces, space_members, space_messages;
exception when duplicate_object then null; end $$;

-- 5. Владелец Quik создаёт мессенджер из панели (owner.html), например:
--    select create_space('Команда клуба', 'komanda', 'логин_владельца_мессенджера');
