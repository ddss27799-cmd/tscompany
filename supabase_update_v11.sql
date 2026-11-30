-- ==========================================================
--  QUIK — обновление v11: маркетплейс (товары, заказы, QR и подтверждение выдачи)
--  Оплата происходит вне Quik: покупатель и продавец договариваются сами при встрече.
--  Запускать после v10. Можно запускать повторно.
-- ==========================================================

-- 1. Товары
create table if not exists market_listings (
  id          uuid primary key default gen_random_uuid(),
  seller_id   uuid not null references profiles(id) on delete cascade,
  title       text not null check (char_length(title) between 2 and 80),
  description text not null default '' check (char_length(description) <= 1000),
  price_text  text not null default '' check (char_length(price_text) <= 40),
  icon        text not null default '📦' check (char_length(icon) <= 8),
  status      text not null default 'active' check (status in ('active','reserved','sold','hidden')),
  created_at  timestamptz not null default now()
);

-- 2. Заказы. Статусы: ordered → shipping → arrived → handed → completed (или cancelled)
create table if not exists market_orders (
  id              uuid primary key default gen_random_uuid(),
  listing_id      uuid references market_listings(id) on delete set null,
  buyer_id        uuid not null references profiles(id) on delete cascade,
  seller_id       uuid not null references profiles(id) on delete cascade,
  title           text not null,
  price_text      text not null default '',
  status          text not null default 'ordered'
                  check (status in ('ordered','shipping','arrived','handed','completed','cancelled')),
  buyer_code_hash text not null,
  code_attempts   int not null default 0,
  qr_hash         text unique,
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

-- 3. Уведомления (каждый получатель видит только свои)
create table if not exists market_events (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references profiles(id) on delete cascade,
  order_id   uuid references market_orders(id) on delete cascade,
  text       text not null,
  created_at timestamptz not null default now()
);
create index if not exists market_events_user on market_events (user_id, created_at);

alter table market_listings enable row level security;
alter table market_orders   enable row level security;
alter table market_events   enable row level security;

drop policy if exists "listings read"  on market_listings;
drop policy if exists "orders read"    on market_orders;
drop policy if exists "events read"    on market_events;
create policy "listings read" on market_listings for select to authenticated
  using (status <> 'hidden' or seller_id = auth.uid());
create policy "orders read" on market_orders for select to authenticated
  using (buyer_id = auth.uid() or seller_id = auth.uid());
create policy "events read" on market_events for select to authenticated
  using (user_id = auth.uid());
-- записи только через функции

-- Проверка: владелец или админ Quik (курьер, который сканирует QR)
create or replace function is_courier() returns boolean
language sql stable security definer set search_path = public as $$
  select exists(select 1 from profiles where id = auth.uid() and role in ('owner','admin') and banned = false);
$$;

create or replace function market_code() returns text
language sql volatile as $$
  select upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 4) || '-' ||
               substr(replace(gen_random_uuid()::text, '-', ''), 1, 4));
$$;

create or replace function market_token() returns text
language sql volatile as $$
  select replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
$$;

create or replace function market_me() returns uuid
language plpgsql stable security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  if exists(select 1 from profiles where id = uid and banned) then raise exception 'Аккаунт заблокирован'; end if;
  return uid;
end $$;

-- 4. Товары
create or replace function create_listing(p_title text, p_description text, p_price_text text, p_icon text)
returns uuid language plpgsql security definer set search_path = public as $$
declare uid uuid := market_me(); lid uuid;
begin
  if char_length(trim(p_title)) < 2 then raise exception 'Название минимум 2 символа'; end if;
  insert into market_listings (seller_id, title, description, price_text, icon)
    values (uid, trim(p_title), coalesce(trim(p_description), ''), coalesce(trim(p_price_text), ''),
            coalesce(nullif(trim(p_icon), ''), '📦'))
    returning id into lid;
  return lid;
end $$;

create or replace function set_listing_status(p_listing uuid, p_status text) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := market_me();
begin
  if p_status not in ('active','hidden') then raise exception 'Недопустимый статус'; end if;
  update market_listings set status = p_status
    where id = p_listing and seller_id = uid and status in ('active','hidden');
  if not found then raise exception 'Товар нельзя изменить (он зарезервирован или не ваш)'; end if;
end $$;

-- 5. Заказ: покупатель оформляет товар и получает код получения (показывается один раз)
create or replace function order_listing(p_listing uuid) returns text
language plpgsql security definer set search_path = public as $$
declare uid uuid := market_me(); l market_listings%rowtype; code text; oid uuid;
begin
  select * into l from market_listings where id = p_listing for update;
  if not found or l.status <> 'active' then raise exception 'Товар уже недоступен'; end if;
  if l.seller_id = uid and not exists(select 1 from profiles where id = uid and role = 'owner') then
    raise exception 'Нельзя купить свой товар';
  end if;
  code := market_code();
  insert into market_orders (listing_id, buyer_id, seller_id, title, price_text, buyer_code_hash)
    values (l.id, uid, l.seller_id, l.title, l.price_text, quik_hash(code))
    returning id into oid;
  update market_listings set status = 'reserved' where id = l.id;
  insert into market_events (user_id, order_id, text) values
    (l.seller_id, oid, 'Новый заказ: ' || l.title || ' · покупатель @' || (select username from profiles where id = uid)),
    (uid, oid, 'Заказ оформлен: ' || l.title || '. Ожидайте отправки от продавца.');
  return code;
end $$;

-- покупатель может заново получить код (старый перестаёт работать), пока выдача не подтверждена
create or replace function regen_buyer_code(p_order uuid) returns text
language plpgsql security definer set search_path = public as $$
declare uid uuid := market_me(); code text;
begin
  code := market_code();
  update market_orders set buyer_code_hash = quik_hash(code), code_attempts = 0, updated_at = now()
    where id = p_order and buyer_id = uid and status in ('ordered','shipping','arrived');
  if not found then raise exception 'Код уже нельзя изменить'; end if;
  return code;
end $$;

-- покупатель отменяет, пока продавец не отправил
create or replace function cancel_order(p_order uuid) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := market_me(); o market_orders%rowtype;
begin
  update market_orders set status = 'cancelled', updated_at = now()
    where id = p_order and buyer_id = uid and status = 'ordered' returning * into o;
  if not found then raise exception 'Заказ нельзя отменить'; end if;
  update market_listings set status = 'active' where id = o.listing_id and status = 'reserved';
  insert into market_events (user_id, order_id, text)
    values (o.seller_id, o.id, 'Покупатель отменил заказ: ' || o.title);
end $$;

-- 6. Продавец: «В пути» — получает QR (токен показывается один раз)
create or replace function seller_ship(p_order uuid) returns text
language plpgsql security definer set search_path = public as $$
declare uid uuid := market_me(); tok text; o market_orders%rowtype;
begin
  tok := market_token();
  update market_orders set status = 'shipping', qr_hash = quik_hash(tok), updated_at = now()
    where id = p_order and seller_id = uid and status = 'ordered' returning * into o;
  if not found then raise exception 'Заказ нельзя отправить (он не в статусе «оформлен»)'; end if;
  insert into market_events (user_id, order_id, text)
    values (o.buyer_id, o.id, 'Заказ в пути: ' || o.title);
  return tok;
end $$;

-- продавец может перевыпустить QR, если он потерян (старый перестаёт работать)
create or replace function seller_reissue_qr(p_order uuid) returns text
language plpgsql security definer set search_path = public as $$
declare uid uuid := market_me(); tok text := market_token();
begin
  update market_orders set qr_hash = quik_hash(tok), updated_at = now()
    where id = p_order and seller_id = uid and status in ('shipping','arrived');
  if not found then raise exception 'QR уже нельзя перевыпустить'; end if;
  return tok;
end $$;

-- 7. Курьер (владелец/админ): открыл QR — заказ приехал
create or replace function mark_arrived(p_token text) returns uuid
language plpgsql security definer set search_path = public as $$
declare o market_orders%rowtype;
begin
  if not is_courier() then raise exception 'Отмечать приезд могут владелец или админ Quik'; end if;
  update market_orders set status = 'arrived', updated_at = now()
    where qr_hash = quik_hash(p_token) and status = 'shipping' returning * into o;
  if found then
    insert into market_events (user_id, order_id, text) values
      (o.buyer_id, o.id, 'Заказ приехал: ' || o.title || '. Встретьтесь с продавцом и назовите код получения.'),
      (o.seller_id, o.id, 'Заказ приехал: ' || o.title || '. Курьер подтвердит выдачу по коду покупателя.');
    return o.id;
  end if;
  select * into o from market_orders where qr_hash = quik_hash(p_token);
  if not found then raise exception 'QR не найден'; end if;
  return o.id;
end $$;

-- сведения о заказе для курьера (по QR)
create or replace function courier_order_info(p_token text)
returns table (order_id uuid, title text, price_text text, status text, buyer text, seller text)
language plpgsql security definer set search_path = public as $$
begin
  if not is_courier() then raise exception 'Доступно владельцу или админу Quik'; end if;
  if not exists(select 1 from market_orders where qr_hash = quik_hash(p_token)) then
    raise exception 'QR не найден';
  end if;
  return query
    select o.id, o.title, o.price_text, o.status,
           (select username from profiles where id = o.buyer_id),
           (select username from profiles where id = o.seller_id)
    from market_orders o where o.qr_hash = quik_hash(p_token);
end $$;

-- 8. Курьер вводит код покупателя: выдача подтверждена
-- Возвращает 'handed' при верном коде и 'wrong' при неверном (попытки считаются, до 10)
create or replace function confirm_handover(p_token text, p_code text) returns text
language plpgsql security definer set search_path = public as $$
declare o market_orders%rowtype;
begin
  if not is_courier() then raise exception 'Доступно владельцу или админу Quik'; end if;
  select * into o from market_orders where qr_hash = quik_hash(p_token) for update;
  if not found then raise exception 'QR не найден'; end if;
  if o.status = 'shipping' then
    update market_orders set status = 'arrived', updated_at = now() where id = o.id;
    o.status := 'arrived';
  end if;
  if o.status <> 'arrived' then raise exception 'Выдача уже подтверждена или заказ отменён'; end if;
  if o.code_attempts >= 10 then
    raise exception 'Слишком много неверных кодов. Покупатель должен получить новый код';
  end if;
  if o.buyer_code_hash <> quik_hash(upper(trim(p_code))) then
    update market_orders set code_attempts = code_attempts + 1 where id = o.id;
    return 'wrong';
  end if;
  update market_orders set status = 'handed', code_attempts = 0, updated_at = now() where id = o.id;
  insert into market_events (user_id, order_id, text) values
    (o.buyer_id, o.id, 'Выдача подтверждена курьером: ' || o.title || '. Оплату согласуйте с продавцом при встрече.'),
    (o.seller_id, o.id, 'Выдача подтверждена курьером: ' || o.title || '. Договоритесь об оплате и отметьте «Получено».');
  return 'handed';
end $$;

-- 9. Продавец: оплата получена, заказ закрыт
create or replace function seller_complete(p_order uuid) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := market_me(); o market_orders%rowtype;
begin
  update market_orders set status = 'completed', updated_at = now()
    where id = p_order and seller_id = uid and status = 'handed' returning * into o;
  if not found then raise exception 'Заказ ещё не выдан курьером'; end if;
  update market_listings set status = 'sold' where id = o.listing_id;
  insert into market_events (user_id, order_id, text)
    values (o.buyer_id, o.id, 'Заказ закрыт: ' || o.title || '. Спасибо!');
end $$;

-- 10. Права на функции
do $$
declare f text;
begin
  for f in select unnest(array[
    'is_courier()','market_me()','market_code()','market_token()',
    'create_listing(text,text,text,text)','set_listing_status(uuid,text)','order_listing(uuid)',
    'regen_buyer_code(uuid)','cancel_order(uuid)','seller_ship(uuid)','seller_reissue_qr(uuid)',
    'mark_arrived(text)','courier_order_info(text)','confirm_handover(text,text)','seller_complete(uuid)'])
  loop
    execute format('revoke all on function %s from public, anon', f);
  end loop;
end $$;
grant execute on function create_listing(text,text,text,text)   to authenticated;
grant execute on function set_listing_status(uuid,text)         to authenticated;
grant execute on function order_listing(uuid)                   to authenticated;
grant execute on function regen_buyer_code(uuid)                to authenticated;
grant execute on function cancel_order(uuid)                    to authenticated;
grant execute on function seller_ship(uuid)                     to authenticated;
grant execute on function seller_reissue_qr(uuid)               to authenticated;
grant execute on function mark_arrived(text)                    to authenticated;
grant execute on function courier_order_info(text)              to authenticated;
grant execute on function confirm_handover(text,text)           to authenticated;
grant execute on function seller_complete(uuid)                 to authenticated;

-- 11. Realtime
do $$ begin
  alter publication supabase_realtime add table market_listings, market_orders, market_events;
exception when duplicate_object then null; end $$;
