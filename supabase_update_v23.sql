-- ==========================================================
--  QUIK — обновление v23
--  Картинки NFT хранятся в базе. Создатель или владелец вставляет ссылку
--  на картинку в форме — правка кода больше не нужна.
--  Запускать после v22. Повторный запуск безопасен.
-- ==========================================================

-- 1. КАРТИНКА В БАЗЕ --------------------------------------------------------
-- Допустимо: https-ссылка или путь к файлу сайта (assets/… или christmas-…). Пусто = значок 💎.
alter table nft_items add column if not exists image_url text;
alter table nft_items drop constraint if exists nft_items_image_url_check;
alter table nft_items add constraint nft_items_image_url_check check (
  image_url is null
  or (char_length(image_url) <= 500
      and (image_url ~* '^https://[^[:space:]]+$' or image_url ~ '^(assets|christmas-)[A-Za-z0-9._/-]+$'))
);

-- Встроенные NFT получают свои картинки
update nft_items set image_url = 'christmas-gift.png' where key = 'gift' and image_url is null;
update nft_items set image_url = 'christmas-boy.png'  where key = 'boy'  and image_url is null;
update nft_items set image_url = 'christmas-dino.svg' where key = 'dino' and image_url is null;

-- 2. СОЗДАНИЕ NFT ПО ССЫЛКЕ (нужно разрешение nft.manage) ---------------------
create or replace function create_nft_v2(
  p_key text, p_title text, p_chance numeric, p_max int,
  p_kind text, p_rarity text, p_tradable boolean, p_image text
) returns text
language plpgsql security definer set search_path = public as $$
declare v_key text := lower(trim(p_key)); v_img text := nullif(trim(coalesce(p_image, '')), '');
begin
  if not has_perm('nft.manage') then raise exception 'Нет разрешения на создание NFT'; end if;
  if v_key !~ '^[a-z][a-z0-9_]{1,29}$' then raise exception 'Ключ NFT: латиница, цифры и _'; end if;
  if char_length(trim(coalesce(p_title, ''))) < 1 then raise exception 'Укажите название'; end if;
  if p_chance is null or p_chance < 0 or p_chance > 1 then raise exception 'Шанс от 0 до 100%%'; end if;
  if p_max is not null and p_max < 1 then raise exception 'Лимит тиража от 1'; end if;
  if p_kind not in ('collectible', 'frame', 'banner') then raise exception 'Тип: коллекционный, рамка или баннер'; end if;
  if p_rarity not in ('common', 'rare', 'epic', 'mythic') then raise exception 'Неизвестная редкость'; end if;
  if v_img is not null and v_img !~* '^https://' and v_img !~ '^(assets|christmas-)' then
    raise exception 'Ссылка должна начинаться с https://';
  end if;

  insert into nft_items (key, title, drop_chance, max_supply, kind, rarity, tradable, image_url)
    values (v_key, trim(p_title), p_chance, p_max, p_kind, p_rarity, coalesce(p_tradable, true), v_img);
  insert into audit_log (actor_id, target_id, action, value) values (auth.uid(), null, 'nft', v_key);
  return v_key;
exception when check_violation then
  raise exception 'Ссылка на картинку должна быть https:// адресом';
end $$;

-- 3. СМЕНА КАРТИНКИ У СУЩЕСТВУЮЩЕГО NFT --------------------------------------
create or replace function set_nft_image(p_key text, p_image text) returns text
language plpgsql security definer set search_path = public as $$
declare v_img text := nullif(trim(coalesce(p_image, '')), '');
begin
  if not has_perm('nft.manage') then raise exception 'Нет разрешения на изменение NFT'; end if;
  update nft_items set image_url = v_img where key = p_key;
  if not found then raise exception 'NFT не найден'; end if;
  insert into audit_log (actor_id, target_id, action, value) values (auth.uid(), null, 'nft_image', p_key);
  return p_key;
exception when check_violation then
  raise exception 'Ссылка на картинку должна быть https:// адресом';
end $$;

-- 4. ПРАВА ------------------------------------------------------------------
revoke all on function create_nft_v2(text, text, numeric, int, text, text, boolean, text) from public, anon;
revoke all on function set_nft_image(text, text) from public, anon;
grant execute on function create_nft_v2(text, text, numeric, int, text, text, boolean, text) to authenticated;
grant execute on function set_nft_image(text, text) to authenticated;
