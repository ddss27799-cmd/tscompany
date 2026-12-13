-- ==========================================================
--  QUIK — обновление v38: новые редкости и апгрейды всех подарков
--  • Новые ступени после «Легендарного»: Hacker, Secret, Divine, Ultra Legendary.
--  • Все подарки можно улучшать: 5 тапов поднимают на одну ступень, до высшей.
--  • Для каждой новой ступени есть призы, для трёх из них есть NFT.
--  Запускать после v31 (порядок — по номерам). Повторный запуск безопасен.
-- ==========================================================

-- 1. Лесенка редкостей ----------------------------------------
create or replace function gift_ladder() returns text[] language sql immutable as $$
  select array['common','rare','superrare','epic','mythic','legendary','hacker','secret','divine','ultra_legendary']::text[];
$$;

create or replace function gift_next_tier(p_tier text) returns text language sql immutable as $$
  select (gift_ladder())[array_position(gift_ladder(), p_tier) + 1];
$$;

-- 2. Разрешённые значения (расширяем) ------------------------
alter table gift_units drop constraint if exists gift_units_tier_check;
alter table gift_units add constraint gift_units_tier_check check (tier in ('common', 'rare', 'superrare', 'epic', 'mythic', 'legendary', 'hacker', 'secret', 'divine', 'ultra_legendary'));
alter table gift_prizes drop constraint if exists gift_prizes_tier_check;
alter table gift_prizes add constraint gift_prizes_tier_check check (tier in ('common', 'rare', 'superrare', 'epic', 'mythic', 'legendary', 'hacker', 'secret', 'divine', 'ultra_legendary'));
alter table nft_items drop constraint if exists nft_items_rarity_check;
alter table nft_items add constraint nft_items_rarity_check check (rarity in ('common', 'rare', 'superrare', 'epic', 'mythic', 'legendary', 'hacker', 'secret', 'divine', 'ultra_legendary'));

-- 3. Новые NFT (выдаются призами, случайной коробкой не выпадают)
insert into nft_items (key, title, drop_chance, max_supply, kind, rarity, tradable, image_url) values
  ('hacker_core',  'Ядро хакера',          0, null, 'collectible', 'hacker',          true, 'christmas-nft-hacker-core.png'),
  ('secret_vault', 'Секретный сейф',       0, null, 'collectible', 'secret',          true, 'christmas-nft-secret-vault.png'),
  ('divine_halo',  'Божественный ореол',   0, 300,  'collectible', 'divine',          true, 'christmas-nft-divine-halo.png'),
  ('ultra_crown',  'Ультра-корона',        0, 100,  'collectible', 'ultra_legendary', true, 'christmas-nft-ultra-crown.png')
on conflict (key) do nothing;

-- 4. Призы для новых ступеней (amount не больше 1000 по ограничению таблицы)
insert into gift_prizes (tier, kind, amount, nft_key, weight, title) values
  ('hacker',          'coins',     300, null,          40, '300 монет'),
  ('hacker',          'crystals',   15, null,          30, '15 кристаллов'),
  ('hacker',          'nft',         0, 'hacker_core', 10, 'Ядро хакера'),
  ('secret',          'coins',     500, null,          35, '500 монет'),
  ('secret',          'crystals',   25, null,          30, '25 кристаллов'),
  ('secret',          'nft',         0, 'secret_vault', 8, 'Секретный сейф'),
  ('divine',          'coins',     800, null,          30, '800 монет'),
  ('divine',          'crystals',   40, null,          25, '40 кристаллов'),
  ('divine',          'nft',         0, 'divine_halo',  6, 'Божественный ореол'),
  ('ultra_legendary', 'coins',    1000, null,          25, '1000 монет'),
  ('ultra_legendary', 'crystals',   80, null,          20, '80 кристаллов'),
  ('ultra_legendary', 'nft',         0, 'ultra_crown',  4, 'Ультра-корона')
on conflict (tier, title) do nothing;

-- 5. Апгрейд у всех подарков -------------------------------
-- Все новые подарки получают право на апгрейд, и уже лежащие тоже.
create or replace function gift_units_force_upgrade() returns trigger language plpgsql as $$
begin
  new.upgradable := gift_next_tier(new.tier) is not null;
  return new;
end $$;
drop trigger if exists gift_units_force_upgrade on gift_units;
create trigger gift_units_force_upgrade before insert on gift_units
  for each row execute function gift_units_force_upgrade();

update gift_units set upgradable = true where opened_at is null and gift_next_tier(tier) is not null;

-- 6. Тап: 5 тапов поднимают на одну ступень, можно повторять до высшей
create or replace function gift_unit_tap(p_id uuid) returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); u gift_units%rowtype; nxt text; v_up boolean := false;
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  select * into u from gift_units where id = p_id and user_id = uid and opened_at is null for update;
  if not found then raise exception 'Подарок не найден или уже открыт'; end if;
  nxt := gift_next_tier(u.tier);
  if not u.upgradable or nxt is null then raise exception 'Этот подарок уже на высшей ступени'; end if;

  update gift_units set taps = taps + 1 where id = p_id returning * into u;
  if u.taps >= 5 then
    update gift_units
      set tier = nxt, taps = 0, upgraded = true, upgradable = gift_next_tier(nxt) is not null
      where id = p_id returning * into u;
    v_up := true;
  end if;
  return jsonb_build_object('id', u.id, 'taps', u.taps, 'tier', u.tier,
                            'upgraded', u.upgraded, 'upgradable', u.upgradable,
                            'upgrades', array_position(gift_ladder(), u.tier) - 1,
                            'tier_up', v_up);
end $$;

-- 7. Создание NFT: принимаем новые редкости ------------------
create or replace function create_nft_v2(p_key text, p_title text, p_chance numeric, p_max int, p_kind text, p_rarity text, p_tradable boolean, p_image text) returns text language plpgsql security definer set search_path = public as $$
declare v_key text := lower(trim(p_key)); v_img text := nullif(trim(coalesce(p_image, '')), '');
begin
  if not has_perm('nft.manage') then raise exception 'Нет разрешения на создание NFT'; end if;
  if v_key !~ '^[a-z][a-z0-9_]{1,29}$' then raise exception 'Ключ NFT: латиница, цифры и _'; end if;
  if char_length(trim(coalesce(p_title, ''))) < 1 then raise exception 'Укажите название'; end if;
  if p_chance is null or p_chance < 0 or p_chance > 1 then raise exception 'Шанс от 0 до 100%%'; end if;
  if p_max is not null and p_max < 1 then raise exception 'Лимит тиража от 1'; end if;
  if p_kind not in ('collectible', 'frame', 'banner') then raise exception 'Тип: коллекционный, рамка или баннер'; end if;
  if p_rarity not in ('common', 'rare', 'superrare', 'epic', 'mythic', 'legendary', 'hacker', 'secret', 'divine', 'ultra_legendary') then raise exception 'Неизвестная редкость'; end if;
  if v_img is not null and v_img !~* '^https://' and v_img !~ '^(assets|christmas-)' then
    raise exception 'Ссылка должна начинаться с https://';
  end if;

  insert into nft_items (key, title, drop_chance, max_supply, kind, rarity, tradable, image_url)
    values (v_key, trim(p_title), p_chance, p_max, p_kind, p_rarity, coalesce(p_tradable, true), v_img);
  insert into audit_log (actor_id, target_id, action, value) values (auth.uid(), null, 'nft', v_key);
  return v_key;
exception when check_violation then
  raise exception 'Ссылка на картинку должна быть https:// адресом';
end $$;;
