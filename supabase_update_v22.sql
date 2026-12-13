-- ==========================================================
--  QUIK — обновление v22
--  1. Кристаллы — новая валюта. Получаются из призов, продаж NFT и обмена монет.
--  2. NFT-рынок: лоты за кристаллы, комиссия 5%. Непередаваемые NFT не продаются.
--  3. Рамки аватара и баннеры профиля: видны в профиле и у друзей.
--  4. CreatorNFT: получает каждый Создатель. Не передаётся, сразу надет на профиль.
--  5. Комбинированный подарок: открывается в обычный подарок, с шансом 10% его
--     можно улучшить за 5 тапов. Призы — монеты, кристаллы и NFT.
--  Запускать после v21. Повторный запуск безопасен.
-- ==========================================================

-- 1. ВАЛЮТА И ОФОРМЛЕНИЕ ПРОФИЛЯ -------------------------------------------
alter table profiles add column if not exists crystals  int not null default 0 check (crystals >= 0);
alter table profiles add column if not exists frame_key text;
alter table profiles add column if not exists banner_key text;
alter table profiles add column if not exists frame_nft  uuid;
alter table profiles add column if not exists banner_nft uuid;

-- Кристаллы и оформление меняются только функциями этой версии.
create or replace function guard_economy() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null then
    if new.crystals is distinct from old.crystals
       and coalesce(current_setting('quik.redeem', true), '') <> '1' then
      raise exception 'Кристаллы меняются только через игру и рынок';
    end if;
    if (new.frame_key, new.frame_nft, new.banner_key, new.banner_nft)
       is distinct from (old.frame_key, old.frame_nft, old.banner_key, old.banner_nft)
       and coalesce(current_setting('quik.cosm', true), '') <> '1' then
      raise exception 'Оформление меняется только через инвентарь';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists guard_economy_trg on profiles;
create trigger guard_economy_trg before update on profiles
  for each row execute function guard_economy();

-- 2. NFT: тип, редкость, передаваемость ------------------------------------
alter table nft_items add column if not exists kind text not null default 'collectible'
  check (kind in ('collectible', 'frame', 'banner', 'creator'));
alter table nft_items add column if not exists rarity text not null default 'common'
  check (rarity in ('common', 'rare', 'epic', 'mythic'));
alter table nft_items add column if not exists tradable boolean not null default true;
alter table user_nfts add column if not exists tradable boolean not null default true;

update nft_items set rarity = 'rare'  where key = 'dino';
update nft_items set rarity = 'epic'  where key = 'boy';

-- Новые NFT: рамки, баннеры и CreatorNFT. Редкие выпадают из призов, не случайной коробкой.
insert into nft_items (key, title, drop_chance, kind, rarity, tradable) values
  ('frame_ice',     'Ледяная рамка',            0, 'frame',   'common', true),
  ('frame_aurora',  'Рамка «Северное сияние»',  0, 'frame',   'rare',   true),
  ('frame_galaxy',  'Рамка «Галактика»',        0, 'frame',   'epic',   true),
  ('frame_crown',   'Рамка «Корона»',           0, 'frame',   'mythic', true),
  ('banner_sunset', 'Баннер «Закат»',           0, 'banner',  'common', true),
  ('banner_neon',   'Баннер «Неон»',            0, 'banner',  'rare',   true),
  ('banner_ice',    'Баннер «Лёд»',             0, 'banner',  'epic',   true),
  ('banner_galaxy', 'Баннер «Галактика»',       0, 'banner',  'mythic', true),
  ('creator',       'CreatorNFT',               0, 'creator', 'mythic', false)
on conflict (key) do nothing;

-- Мифические NFT ограничены тиражом
update nft_items set max_supply = 50 where key in ('frame_crown', 'banner_galaxy') and max_supply is null;

-- Выдача NFT: учитывает передаваемость. Сохраняем сигнатуру из v18.
create or replace function mint_nft(p_user uuid, p_key text, p_source text) returns int
language plpgsql security definer set search_path = public as $$
declare v_sn int; v_trad boolean;
begin
  update nft_items set minted = minted + 1
    where key = p_key and (max_supply is null or minted < max_supply)
    returning minted, tradable into v_sn, v_trad;
  if v_sn is null then return null; end if;
  insert into user_nfts (user_id, item_key, serial, source, tradable)
    values (p_user, p_key, v_sn, p_source, v_trad);
  return v_sn;
end $$;
revoke all on function mint_nft(uuid, text, text) from public, anon, authenticated;

-- 3. CREATORNFT -------------------------------------------------------------
-- Выдаётся при назначении роли «creator» (через SQL). Надевается на профиль автоматически.
create or replace function creator_nft_grant() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_sn int; v_nft uuid;
begin
  if new.role = 'creator' and old.role is distinct from 'creator' then
    if not exists(select 1 from user_nfts where user_id = new.id and item_key = 'creator') then
      v_sn := mint_nft(new.id, 'creator', 'creator-role');
    end if;
    select id into v_nft from user_nfts where user_id = new.id and item_key = 'creator' limit 1;
    if v_nft is not null then
      perform set_config('quik.cosm', '1', true);
      update profiles set frame_key = 'creator', frame_nft = v_nft,
                          banner_key = 'creator', banner_nft = v_nft
        where id = new.id and frame_nft is null;
    end if;
  end if;
  return null;
end $$;

drop trigger if exists creator_nft_grant_trg on profiles;
create trigger creator_nft_grant_trg after update of role on profiles
  for each row execute function creator_nft_grant();

-- Создатели, которые уже есть: получают CreatorNFT один раз
do $$
declare r record; v_nft uuid;
begin
  for r in select id from profiles where role = 'creator' loop
    if not exists(select 1 from user_nfts where user_id = r.id and item_key = 'creator') then
      perform mint_nft(r.id, 'creator', 'creator-role');
    end if;
    select id into v_nft from user_nfts where user_id = r.id and item_key = 'creator' limit 1;
    update profiles set frame_key = 'creator', frame_nft = v_nft,
                        banner_key = 'creator', banner_nft = v_nft
      where id = r.id and frame_nft is null and v_nft is not null;
  end loop;
end $$;

-- 4. НАДЕТЬ / СНЯТЬ ---------------------------------------------------------
create or replace function cosm_equip(p_nft uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); n user_nfts%rowtype; k text;
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  select * into n from user_nfts where id = p_nft and user_id = uid;
  if not found then raise exception 'NFT не найден'; end if;
  if exists(select 1 from nft_listings where nft_id = p_nft and status = 'active') then
    raise exception 'NFT выставлен на продажу. Снимите лот, чтобы надеть';
  end if;
  select kind into k from nft_items where key = n.item_key;
  perform set_config('quik.cosm', '1', true);
  if k = 'frame' then
    update profiles set frame_key = n.item_key, frame_nft = n.id where id = uid;
  elsif k = 'banner' then
    update profiles set banner_key = n.item_key, banner_nft = n.id where id = uid;
  elsif k = 'creator' then
    update profiles set frame_key = n.item_key, frame_nft = n.id,
                        banner_key = n.item_key, banner_nft = n.id where id = uid;
  else
    raise exception 'Этот NFT нельзя надеть';
  end if;
  return jsonb_build_object('kind', k, 'key', n.item_key);
end $$;

create or replace function cosm_unequip(p_kind text) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  perform set_config('quik.cosm', '1', true);
  if p_kind = 'frame' then
    update profiles set frame_key = null, frame_nft = null where id = uid;
  elsif p_kind = 'banner' then
    update profiles set banner_key = null, banner_nft = null where id = uid;
  else
    raise exception 'Неизвестный тип оформления';
  end if;
end $$;

-- 5. КРИСТАЛЛЫ: обмен монет и рынок NFT ------------------------------------
-- Курс: 50 монет = 1 кристалл.
create or replace function coins_to_crystals(p_crystals int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); v_coins int; v_cost int; v_cry int;
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  if exists(select 1 from profiles where id = uid and banned) then raise exception 'Аккаунт заблокирован'; end if;
  if p_crystals is null or p_crystals < 1 or p_crystals > 200 then raise exception 'От 1 до 200 кристаллов'; end if;
  v_cost := p_crystals * 50;
  select coins into v_coins from profiles where id = uid for update;
  if v_coins < v_cost then raise exception 'Нужно % монет', v_cost; end if;
  perform set_config('quik.redeem', '1', true);
  update profiles set coins = coins - v_cost, crystals = crystals + p_crystals
    where id = uid returning coins, crystals into v_coins, v_cry;
  return jsonb_build_object('coins', v_coins, 'crystals', v_cry);
end $$;

create table if not exists nft_listings (
  id         uuid primary key default gen_random_uuid(),
  seller_id  uuid not null references profiles(id) on delete cascade,
  nft_id     uuid not null references user_nfts(id) on delete cascade,
  price      int  not null check (price between 1 and 100000),
  status     text not null default 'active' check (status in ('active', 'sold', 'cancelled')),
  buyer_id   uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  sold_at    timestamptz
);
create unique index if not exists nft_listings_one_active on nft_listings(nft_id) where status = 'active';
alter table nft_listings enable row level security;
drop policy if exists "listings read" on nft_listings;
create policy "listings read" on nft_listings for select to authenticated using (true);

create or replace function nft_list(p_nft uuid, p_price int) returns uuid
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); n user_nfts%rowtype; v_id uuid;
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  if exists(select 1 from profiles where id = uid and banned) then raise exception 'Аккаунт заблокирован'; end if;
  if p_price is null or p_price < 1 or p_price > 100000 then raise exception 'Цена от 1 до 100000 кристаллов'; end if;
  select * into n from user_nfts where id = p_nft and user_id = uid for update;
  if not found then raise exception 'NFT не найден'; end if;
  if not n.tradable then raise exception 'Этот NFT нельзя передавать'; end if;
  if exists(select 1 from profiles where id = uid and (frame_nft = p_nft or banner_nft = p_nft)) then
    raise exception 'Снимите оформление перед продажей';
  end if;
  insert into nft_listings (seller_id, nft_id, price) values (uid, p_nft, p_price)
    returning id into v_id;
  return v_id;
end $$;

create or replace function nft_cancel(p_listing uuid) returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  update nft_listings set status = 'cancelled'
    where id = p_listing and seller_id = uid and status = 'active';
  if not found then raise exception 'Лот не найден или уже закрыт'; end if;
end $$;

-- Покупка: 5% комиссии сгорает, остальное продавцу.
create or replace function nft_buy(p_listing uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid(); l nft_listings%rowtype; v_bal int;
  v_fee int; v_proceeds int; v_key text; v_sn int;
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  if exists(select 1 from profiles where id = uid and banned) then raise exception 'Аккаунт заблокирован'; end if;
  select * into l from nft_listings where id = p_listing and status = 'active' for update;
  if not found then raise exception 'Лот уже закрыт'; end if;
  if l.seller_id = uid then raise exception 'Нельзя купить свой лот'; end if;
  select crystals into v_bal from profiles where id = uid for update;
  if v_bal < l.price then raise exception 'Недостаточно кристаллов'; end if;

  v_fee := ceil(l.price * 0.05)::int;
  v_proceeds := l.price - v_fee;
  perform set_config('quik.redeem', '1', true);
  update profiles set crystals = crystals - l.price where id = uid;
  update profiles set crystals = crystals + v_proceeds where id = l.seller_id;
  update user_nfts set user_id = uid where id = l.nft_id;
  update nft_listings set status = 'sold', buyer_id = uid, sold_at = now() where id = l.id;
  insert into audit_log (actor_id, target_id, action, value)
    values (uid, l.seller_id, 'nft_sale', l.price::text);

  select item_key, serial into v_key, v_sn from user_nfts where id = l.nft_id;
  return jsonb_build_object('nft', v_key, 'serial', v_sn, 'balance', v_bal - l.price);
end $$;

-- Активные лоты для рынка
create or replace function nft_market(p_limit int default 100) returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x), '[]'::jsonb) from (
    select jsonb_build_object(
      'id', l.id, 'price', l.price, 'created', l.created_at,
      'mine', l.seller_id = auth.uid(),
      'nft_id', n.id, 'key', n.item_key, 'title', i.title, 'kind', i.kind,
      'rarity', i.rarity, 'serial', n.serial, 'seller', p.username) as x
    from nft_listings l
      join user_nfts n on n.id = l.nft_id
      join nft_items i on i.key = n.item_key
      join profiles p on p.id = l.seller_id
    where l.status = 'active' and p.banned = false
    order by l.created_at desc
    limit least(greatest(p_limit, 1), 200)
  ) s;
$$;

-- Инвентарь NFT: тип, редкость, лот, надет ли
create or replace function nft_inventory() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare uid uuid := auth.uid(); v_out jsonb;
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', n.id, 'key', n.item_key, 'title', i.title, 'serial', n.serial, 'at', n.obtained_at,
      'kind', i.kind, 'rarity', i.rarity, 'tradable', n.tradable,
      'listed', exists(select 1 from nft_listings l where l.nft_id = n.id and l.status = 'active'),
      'equipped', (n.id = pr.frame_nft or n.id = pr.banner_nft))
      order by n.obtained_at desc), '[]'::jsonb)
    into v_out
    from user_nfts n
      join nft_items i on i.key = n.item_key
      cross join (select frame_nft, banner_nft from profiles where id = uid) pr
    where n.user_id = uid;
  return v_out;
end $$;

-- 6. КОМБИНИРОВАННЫЙ ПОДАРОК: обычный → (10%) улучшение за 5 тапов → приз ---
create table if not exists gift_prizes (
  id      uuid primary key default gen_random_uuid(),
  tier    text not null check (tier in ('common', 'rare')),
  kind    text not null check (kind in ('coins', 'crystals', 'nft')),
  amount  int  not null default 0 check (amount between 0 and 1000),
  nft_key text references nft_items(key),
  weight  int  not null check (weight > 0),
  title   text not null,
  unique (tier, title),
  check ((kind = 'nft') = (nft_key is not null))
);
alter table gift_prizes enable row level security;
drop policy if exists "prizes read" on gift_prizes;
create policy "prizes read" on gift_prizes for select to authenticated using (true);

insert into gift_prizes (tier, kind, amount, nft_key, weight, title) values
  ('common', 'coins',    20, null,           40, '20 монет'),
  ('common', 'coins',    50, null,           25, '50 монет'),
  ('common', 'crystals',  1, null,           20, '1 кристалл'),
  ('common', 'nft',       0, 'frame_ice',    10, 'Ледяная рамка'),
  ('common', 'nft',       0, 'banner_sunset',5,  'Баннер «Закат»'),
  ('rare',   'coins',    80, null,           25, '80 монет'),
  ('rare',   'crystals',  3, null,           30, '3 кристалла'),
  ('rare',   'crystals',  8, null,           10, '8 кристаллов'),
  ('rare',   'nft',       0, 'frame_aurora', 15, 'Рамка «Северное сияние»'),
  ('rare',   'nft',       0, 'banner_neon',  15, 'Баннер «Неон»'),
  ('rare',   'nft',       0, 'frame_galaxy',  5, 'Рамка «Галактика»'),
  ('rare',   'nft',       0, 'banner_ice',    3, 'Баннер «Лёд»'),
  ('rare',   'nft',       0, 'frame_crown',   1, 'Рамка «Корона»'),
  ('rare',   'nft',       0, 'banner_galaxy', 1, 'Баннер «Галактика»')
on conflict (tier, title) do nothing;

create table if not exists gift_units (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references profiles(id) on delete cascade,
  tier       text not null default 'common' check (tier in ('common', 'rare')),
  upgradable boolean not null default false,
  taps       int  not null default 0 check (taps between 0 and 5),
  upgraded   boolean not null default false,
  created_at timestamptz not null default now(),
  opened_at  timestamptz
);
alter table gift_units enable row level security;
drop policy if exists "units own read" on gift_units;
create policy "units own read" on gift_units for select to authenticated using (user_id = auth.uid());

-- Открыть комбинированный подарок: появляется обычный подарок.
-- С шансом 10% он помечается как улучшаемый.
create or replace function open_combined(p_box uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); b gift_boxes%rowtype; u gift_units%rowtype;
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  if exists(select 1 from profiles where id = uid and banned) then raise exception 'Аккаунт заблокирован'; end if;
  select * into b from gift_boxes
    where id = p_box and user_id = uid and opened_at is null and source = 'combine' for update;
  if not found then raise exception 'Комбинированный подарок не найден или уже открыт'; end if;
  delete from gift_boxes where id = p_box;
  insert into gift_units (user_id, tier, upgradable)
    values (uid, 'common', random() < 0.10) returning * into u;
  return jsonb_build_object('id', u.id, 'tier', u.tier, 'upgradable', u.upgradable,
                            'taps', u.taps, 'upgraded', u.upgraded);
end $$;

create or replace function gift_units_list() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare uid uuid := auth.uid(); v_out jsonb;
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'tier', tier, 'upgradable', upgradable,
                 'taps', taps, 'upgraded', upgraded) order by created_at), '[]'::jsonb)
    into v_out from gift_units where user_id = uid and opened_at is null;
  return v_out;
end $$;

-- Тап по улучшаемому подарку. 5 тапов — улучшение до редкого.
create or replace function gift_unit_tap(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); u gift_units%rowtype;
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  select * into u from gift_units where id = p_id and user_id = uid and opened_at is null for update;
  if not found then raise exception 'Подарок не найден или уже открыт'; end if;
  if not u.upgradable or u.upgraded then raise exception 'Этот подарок нельзя улучшить'; end if;

  update gift_units set taps = taps + 1 where id = p_id returning * into u;
  if u.taps >= 5 then
    update gift_units set tier = 'rare', upgraded = true, upgradable = false
      where id = p_id returning * into u;
  end if;
  return jsonb_build_object('id', u.id, 'taps', u.taps, 'tier', u.tier,
                            'upgraded', u.upgraded, 'upgradable', u.upgradable);
end $$;

-- Открыть подарок: приз выбирается по весам среди призов его тира.
create or replace function gift_unit_open(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid(); u gift_units%rowtype; p gift_prizes%rowtype;
  v_sn int; v_fallback boolean := false; v_coins int; v_cry int; v_rarity text;
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  if exists(select 1 from profiles where id = uid and banned) then raise exception 'Аккаунт заблокирован'; end if;
  select * into u from gift_units where id = p_id and user_id = uid and opened_at is null for update;
  if not found then raise exception 'Подарок не найден или уже открыт'; end if;

  -- Взвешенный выбор без смещения: ключ = random()^(1/вес), берём максимум
  select * into p from gift_prizes where tier = u.tier
    order by power(random(), 1.0 / weight::float8) desc limit 1;
  if not found then raise exception 'Призы не настроены'; end if;

  perform set_config('quik.redeem', '1', true);
  if p.kind = 'nft' then
    v_sn := mint_nft(uid, p.nft_key, 'gift-unit');
    if v_sn is null then
      -- тираж закончился: вместо NFT начисляем монеты
      update profiles set coins = coins + 50 where id = uid;
      v_fallback := true;
    end if;
  elsif p.kind = 'coins' then
    update profiles set coins = coins + p.amount where id = uid;
  else
    update profiles set crystals = crystals + p.amount where id = uid;
  end if;

  update gift_units set opened_at = now() where id = p_id;
  select coins, crystals into v_coins, v_cry from profiles where id = uid;

  select coalesce((select rarity from nft_items where key = p.nft_key), u.tier)
    into v_rarity;
  if p.kind <> 'nft' then v_rarity := u.tier; end if;

  return jsonb_build_object(
    'tier', u.tier,
    'kind', case when v_fallback then 'coins' else p.kind end,
    'title', case when v_fallback then '50 монет (тираж NFT закончился)' else p.title end,
    'amount', case when v_fallback then 50 else p.amount end,
    'nft', case when p.kind = 'nft' and not v_fallback then p.nft_key end,
    'serial', case when p.kind = 'nft' and not v_fallback then v_sn end,
    'rarity', v_rarity,
    'coins', v_coins, 'crystals', v_cry);
end $$;

-- 7. ПРАВА ------------------------------------------------------------------
revoke all on function creator_nft_grant()          from public, anon, authenticated;
revoke all on function guard_economy()              from public, anon, authenticated;
revoke all on function cosm_equip(uuid)             from public, anon;
revoke all on function cosm_unequip(text)           from public, anon;
revoke all on function coins_to_crystals(int)       from public, anon;
revoke all on function nft_list(uuid, int)          from public, anon;
revoke all on function nft_cancel(uuid)             from public, anon;
revoke all on function nft_buy(uuid)                from public, anon;
revoke all on function nft_market(int)              from public, anon;
revoke all on function nft_inventory()              from public, anon;
revoke all on function open_combined(uuid)          from public, anon;
revoke all on function gift_units_list()            from public, anon;
revoke all on function gift_unit_tap(uuid)          from public, anon;
revoke all on function gift_unit_open(uuid)         from public, anon;

grant execute on function cosm_equip(uuid)          to authenticated;
grant execute on function cosm_unequip(text)        to authenticated;
grant execute on function coins_to_crystals(int)    to authenticated;
grant execute on function nft_list(uuid, int)       to authenticated;
grant execute on function nft_cancel(uuid)          to authenticated;
grant execute on function nft_buy(uuid)             to authenticated;
grant execute on function nft_market(int)           to authenticated;
grant execute on function nft_inventory()           to authenticated;
grant execute on function open_combined(uuid)       to authenticated;
grant execute on function gift_units_list()         to authenticated;
grant execute on function gift_unit_tap(uuid)       to authenticated;
grant execute on function gift_unit_open(uuid)      to authenticated;
