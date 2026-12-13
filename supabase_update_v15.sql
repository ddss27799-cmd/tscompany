-- ==========================================================
-- v15: общий магазин ботов и расширений
-- Элементы создаёт пользователь (конструктор или код).
-- Новый элемент попадает на проверку (pending) и виден всем только после одобрения.
-- Записи идут только через функции (RPC), прямой insert/update в таблицы закрыт.
-- Код бота выполняется в песочнице на странице (см. code_bot.js), сервер его не исполняет.
-- Запускать после supabase_update_v14.sql. Повторный запуск безопасен.
-- ==========================================================

-- 1. Таблицы ------------------------------------------------

create table if not exists store_items (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null references profiles(id) on delete cascade,
  kind        text not null check (kind in ('bot', 'extension')),
  mode        text not null check (mode in ('constructor', 'code')),
  title       text not null check (char_length(title) between 2 and 60),
  description text not null default '' check (char_length(description) <= 200),
  config      jsonb,
  code        text,
  status      text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at  timestamptz not null default now(),
  constraint store_items_payload check (
    (mode = 'constructor' and config is not null and code is null
       and octet_length(config::text) <= 50000)
    or
    (mode = 'code' and code is not null and config is null
       and char_length(code) <= 20000)
  )
);

create index if not exists store_items_status_idx on store_items (status, created_at desc);
create index if not exists store_items_owner_idx on store_items (owner_id);

create table if not exists store_installs (
  user_id    uuid not null references profiles(id) on delete cascade,
  item_id    uuid not null references store_items(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, item_id)
);

alter table store_items enable row level security;
alter table store_installs enable row level security;

-- 2. Политики чтения ----------------------------------------
-- Запись только через функции ниже, поэтому insert/update/delete политик нет.

drop policy if exists "store items read" on store_items;
create policy "store items read" on store_items for select to authenticated
  using (status = 'approved' or owner_id = auth.uid() or is_admin_or_owner());

drop policy if exists "store installs read" on store_installs;
create policy "store installs read" on store_installs for select to authenticated
  using (user_id = auth.uid());

-- 3. Функции ------------------------------------------------

-- Публикация своего бота или расширения. Сразу уходит на проверку.
create or replace function publish_store_item(
  p_kind text, p_mode text, p_title text, p_description text,
  p_config jsonb, p_code text
) returns uuid
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); nid uuid;
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  if exists(select 1 from profiles where id = uid and banned) then
    raise exception 'Аккаунт заблокирован';
  end if;
  if (select count(*) from store_items where owner_id = uid) >= 20 then
    raise exception 'Не больше 20 элементов в магазине на аккаунт';
  end if;
  if p_mode not in ('constructor', 'code') then raise exception 'Неверный способ создания'; end if;
  if p_mode = 'code' then
    p_config := null;
  else
    p_code := null;
  end if;
  insert into store_items (owner_id, kind, mode, title, description, config, code)
    values (uid, p_kind, p_mode, trim(p_title), trim(coalesce(p_description, '')), p_config, p_code)
    returning id into nid;
  return nid;
end $$;

-- Удалить свой элемент (модератор может удалить любой).
create or replace function delete_store_item(p_id uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  delete from store_items
   where id = p_id and (owner_id = uid or is_admin_or_owner());
  if not found then raise exception 'Элемент не найден или нет прав'; end if;
end $$;

-- Одобрить или отклонить элемент: только администрация.
create or replace function set_store_item_status(p_id uuid, p_status text)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin_or_owner() then raise exception 'Проверять элементы может только администрация'; end if;
  if p_status not in ('approved', 'rejected', 'pending') then raise exception 'Неверный статус'; end if;
  update store_items set status = p_status where id = p_id;
  if not found then raise exception 'Элемент не найден'; end if;
end $$;

-- Установить или убрать одобренный элемент.
create or replace function set_store_install(p_id uuid, p_on boolean)
returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  if p_on then
    if not exists(select 1 from store_items where id = p_id and status = 'approved') then
      raise exception 'Элемент недоступен для установки';
    end if;
    insert into store_installs (user_id, item_id) values (uid, p_id)
      on conflict do nothing;
  else
    delete from store_installs where user_id = uid and item_id = p_id;
  end if;
end $$;

-- 4. Права --------------------------------------------------

revoke all on function publish_store_item(text, text, text, text, jsonb, text) from public, anon;
revoke all on function delete_store_item(uuid) from public, anon;
revoke all on function set_store_item_status(uuid, text) from public, anon;
revoke all on function set_store_install(uuid, boolean) from public, anon;

grant execute on function publish_store_item(text, text, text, text, jsonb, text) to authenticated;
grant execute on function delete_store_item(uuid) to authenticated;
grant execute on function set_store_item_status(uuid, text) to authenticated;
grant execute on function set_store_install(uuid, boolean) to authenticated;
