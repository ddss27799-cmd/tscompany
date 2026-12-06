-- ==========================================================
--  QUIK — обновление v28: Магазин призов
--  • Товары: подарки (коробка с шансом на NFT) и готовые NFT.
--  • Оплата монетами или кристаллами. Баланс меняется только на сервере.
--  • Остаток, лимит, включение и выключение товара.
--  • Управлять товарами может тот, у кого есть право «Подарки» (gifts.send) или Создатель.
--  Запускать после v27. Повторный запуск безопасен.
-- ==========================================================

create table if not exists shop_items (
  id          uuid primary key default gen_random_uuid(),
  title       text not null check (char_length(title) between 1 and 80),
  description text not null default '' check (char_length(description) <= 300),
  emoji       text not null default '🎁' check (char_length(emoji) <= 8),
  kind        text not null check (kind in ('box', 'nft')),
  nft_key     text references nft_items(key),
  box_chance  numeric(6,5) not null default 0 check (box_chance between 0 and 1),
  price       int not null check (price between 1 and 100000),
  currency    text not null default 'coins' check (currency in ('coins', 'crystals')),
  stock       int check (stock is null or stock >= 0),
  sold        int not null default 0,
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  constraint shop_nft_needs_key check (kind <> 'nft' or nft_key is not null)
);

create table if not exists shop_purchases (
  id         uuid primary key default gen_random_uuid(),
  item_id    uuid not null references shop_items(id) on delete cascade,
  user_id    uuid not null references profiles(id) on delete cascade,
  price      int not null,
  currency   text not null,
  created_at timestamptz not null default now()
);

alter table shop_items     enable row level security;
alter table shop_purchases enable row level security;

drop policy if exists "shop items read" on shop_items;
create policy "shop items read" on shop_items for select to authenticated using (true);
drop policy if exists "shop purchases own" on shop_purchases;
create policy "shop purchases own" on shop_purchases for select to authenticated using (user_id = auth.uid());
-- изменения только через функции ниже

-- Может ли пользователь управлять магазином
create or replace function shop_can_manage() returns boolean
language sql stable security definer set search_path = public as $$
  select is_creator() or has_perm('gifts.send');
$$;

-- 1. Список товаров и баланс ----------------------------------
create or replace function shop_list() returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); v_coins int; v_cry int; v_manage boolean; v_items jsonb;
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  select coins, crystals into v_coins, v_cry from profiles where id = uid;
  v_manage := shop_can_manage();
  select coalesce(jsonb_agg(to_jsonb(i) order by i.price), '[]'::jsonb) into v_items
    from shop_items i
    where i.active or v_manage;
  return jsonb_build_object('coins', coalesce(v_coins, 0), 'crystals', coalesce(v_cry, 0),
                            'manage', v_manage, 'items', v_items);
end $$;

-- 2. Покупка --------------------------------------------------
create or replace function shop_buy(p_item uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  it shop_items%rowtype;
  v_banned boolean; v_coins int; v_cry int; v_balance int;
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  select banned into v_banned from profiles where id = uid;
  if v_banned then raise exception 'Аккаунт заблокирован'; end if;

  select * into it from shop_items where id = p_item for update;
  if not found or not it.active then raise exception 'Товар недоступен'; end if;
  if it.stock is not null and it.stock <= 0 then raise exception 'Товар закончился'; end if;

  select coins, crystals into v_coins, v_cry from profiles where id = uid for update;
  v_balance := case when it.currency = 'coins' then v_coins else v_cry end;
  if v_balance < it.price then
    raise exception 'Не хватает %', case when it.currency = 'coins' then 'монет' else 'кристаллов' end;
  end if;

  perform set_config('quik.redeem', '1', true);
  if it.currency = 'coins' then
    update profiles set coins = coins - it.price where id = uid;
  else
    update profiles set crystals = crystals - it.price where id = uid;
  end if;

  if it.kind = 'box' then
    insert into gift_boxes (user_id, source, nft_key, nft_chance, coins, created_by)
      values (uid, 'shop', it.nft_key, it.box_chance, 0, uid);
  else
    perform mint_nft(uid, it.nft_key, 'shop');
  end if;

  update shop_items set sold = sold + 1, stock = case when stock is null then null else stock - 1 end
    where id = it.id;
  insert into shop_purchases (item_id, user_id, price, currency) values (it.id, uid, it.price, it.currency);

  return jsonb_build_object('title', it.title, 'kind', it.kind, 'price', it.price, 'currency', it.currency);
end $$;

-- 3. Создать или изменить товар (Создатель / право «Подарки») -
create or replace function shop_save(
  p_id uuid, p_title text, p_description text, p_emoji text, p_kind text,
  p_nft_key text, p_chance numeric, p_price int, p_currency text, p_stock int, p_active boolean)
returns uuid
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not shop_can_manage() then raise exception 'Нет разрешения на управление магазином'; end if;
  if p_kind not in ('box', 'nft') then raise exception 'Неизвестный тип товара'; end if;
  if p_currency not in ('coins', 'crystals') then raise exception 'Неизвестная валюта'; end if;
  if p_id is null then
    insert into shop_items (title, description, emoji, kind, nft_key, box_chance, price, currency, stock, active)
      values (trim(p_title), coalesce(p_description, ''), coalesce(nullif(p_emoji, ''), '🎁'), p_kind,
              p_nft_key, coalesce(p_chance, 0), p_price, p_currency, p_stock, coalesce(p_active, true))
      returning id into v_id;
  else
    update shop_items set title = trim(p_title), description = coalesce(p_description, ''),
      emoji = coalesce(nullif(p_emoji, ''), '🎁'), kind = p_kind, nft_key = p_nft_key,
      box_chance = coalesce(p_chance, 0), price = p_price, currency = p_currency,
      stock = p_stock, active = coalesce(p_active, active)
      where id = p_id returning id into v_id;
    if not found then raise exception 'Товар не найден'; end if;
  end if;
  return v_id;
end $$;

create or replace function shop_set_active(p_id uuid, p_active boolean) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if not shop_can_manage() then raise exception 'Нет разрешения на управление магазином'; end if;
  update shop_items set active = p_active where id = p_id;
  if not found then raise exception 'Товар не найден'; end if;
  return p_active;
end $$;

-- 4. Стартовый ассортимент (повторный запуск не дублирует) -----
insert into shop_items (title, description, emoji, kind, nft_key, box_chance, price, currency, stock, active)
select * from (values
  ('Новогодний подарок', 'Коробка с шансом 15% на NFT «Новогодний подарок».', '🎁', 'box', 'gift', 0.15::numeric, 150, 'coins', null::int, true),
  ('Коробка с Мальчиком Q', 'Коробка с шансом 5% на редкого «Мальчика Q».', '🎈', 'box', 'boy', 0.05::numeric, 400, 'coins', null::int, true),
  ('Кристалл снежинки', 'Готовый NFT-коллекционный предмет. Редкий.', '❄️', 'nft', 'crystal_flake', 0::numeric, 10, 'crystals', 20, true),
  ('Звёздная спираль', 'Готовый NFT-коллекционный предмет. Эпический.', '🌟', 'nft', 'star_spiral', 0::numeric, 15, 'crystals', 20, true),
  ('Ледяной самоцвет', 'Мифический NFT. Тираж ограничен.', '💎', 'nft', 'ice_gem', 0::numeric, 40, 'crystals', 10, true)
) as v(title, description, emoji, kind, nft_key, box_chance, price, currency, stock, active)
where not exists (select 1 from shop_items);

grant execute on function shop_list()                 to authenticated;
grant execute on function shop_buy(uuid)              to authenticated;
grant execute on function shop_save(uuid, text, text, text, text, text, numeric, int, text, int, boolean) to authenticated;
grant execute on function shop_set_active(uuid, boolean) to authenticated;
grant execute on function shop_can_manage()           to authenticated;
