-- ==========================================================
--  QUIK — обновление v2
--  Запускать в Supabase: SQL Editor → New query → Run.
--  Ничего не удаляет: аккаунты, сообщения, каналы сохраняются.
--  Можно запускать повторно.
-- ==========================================================

-- 1. Роль модератора
alter table profiles drop constraint if exists profiles_role_check;
alter table profiles add constraint profiles_role_check
  check (role in ('user','moderator','admin','owner'));

-- 2. Проверки прав
create or replace function is_admin_or_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from profiles where id = auth.uid() and role in ('owner','admin'));
$$;

create or replace function is_support_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from profiles where id = auth.uid() and role in ('owner','admin','moderator'));
$$;

-- 3. Журнал действий (читает только владелец)
create table if not exists audit_log (
  id         uuid primary key default gen_random_uuid(),
  actor_id   uuid references profiles(id) on delete set null,
  target_id  uuid references profiles(id) on delete cascade,
  action     text not null,
  value      text,
  created_at timestamptz not null default now()
);
alter table audit_log enable row level security;
drop policy if exists "audit read owner" on audit_log;
create policy "audit read owner" on audit_log for select to authenticated using (is_owner());

-- 4. Правила для ролей и банов
--    роль меняет только владелец; бан — владелец и админ;
--    админ не банит владельца и админов и не меняет чужие данные, кроме бана
create or replace function guard_role() returns trigger
language plpgsql security definer set search_path = public as $$
declare actor text;
begin
  select role into actor from profiles where id = auth.uid();

  if new.role is distinct from old.role then
    if auth.uid() is not null and actor is distinct from 'owner' then
      raise exception 'Менять роль может только владелец';
    end if;
    insert into audit_log (actor_id, target_id, action, value)
      values (auth.uid(), old.id, 'role', new.role);
  end if;

  if new.banned is distinct from old.banned then
    if auth.uid() is not null then
      if actor not in ('owner','admin') then
        raise exception 'Банить может только администрация';
      end if;
      if actor = 'admin' and old.role in ('owner','admin') then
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

drop policy if exists "admin updates bans" on profiles;
create policy "admin updates bans" on profiles for update to authenticated
  using (is_admin_or_owner()) with check (is_admin_or_owner());

-- 5. Поддержка: одно открытое обращение на пользователя
create table if not exists support_tickets (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references profiles(id) on delete cascade,
  created_at timestamptz not null default now()
);
create unique index if not exists support_one_open on support_tickets (user_id);

create table if not exists support_messages (
  id         uuid primary key default gen_random_uuid(),
  ticket_id  uuid not null references support_tickets(id) on delete cascade,
  sender_id  uuid references profiles(id) on delete set null,
  kind       text not null default 'text' check (kind in ('text','system','reset_link')),
  body       text not null check (char_length(body) between 1 and 2000),
  created_at timestamptz not null default now()
);
create index if not exists support_msg_ticket on support_messages (ticket_id, created_at);

alter table support_tickets  enable row level security;
alter table support_messages enable row level security;

drop policy if exists "tickets read"  on support_tickets;
drop policy if exists "tickets open"  on support_tickets;
drop policy if exists "tickets close" on support_tickets;
create policy "tickets read" on support_tickets for select to authenticated
  using (user_id = auth.uid() or is_support_staff());
create policy "tickets open" on support_tickets for insert to authenticated
  with check (user_id = auth.uid());
create policy "tickets close" on support_tickets for delete to authenticated
  using (user_id = auth.uid() or is_support_staff());

-- Ссылки сброса (kind = 'reset_link') видит только владелец обращения, сотрудники — нет
drop policy if exists "support read"  on support_messages;
drop policy if exists "support write" on support_messages;
create policy "support read" on support_messages for select to authenticated
  using (
    exists(select 1 from support_tickets t where t.id = ticket_id and t.user_id = auth.uid())
    or (is_support_staff() and kind <> 'reset_link')
  );
create policy "support write" on support_messages for insert to authenticated
  with check (
    sender_id = auth.uid() and kind = 'text' and exists(
      select 1 from support_tickets t
      where t.id = ticket_id and (t.user_id = auth.uid() or is_support_staff()))
  );

-- 6. Realtime для поддержки
do $$ begin
  alter publication supabase_realtime add table support_tickets, support_messages;
exception when duplicate_object then null;
end $$;

-- 7. Назначить роли (подставьте логины; выполняется владельцем из SQL Editor)
-- update profiles set role = 'owner'     where lower(username) = 'timatik';
-- update profiles set role = 'moderator' where lower(username) = 'имя_модератора';
-- update profiles set role = 'admin'     where lower(username) = 'имя_админа';
