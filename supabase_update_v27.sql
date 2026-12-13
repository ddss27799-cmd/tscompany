-- ==========================================================
--  QUIK — обновление v27: новые NFT, созданные кодом
--  Шесть коллекционных предметов с собственными картинками.
--  Выпадают из призов и выдаются Создателем (creator_nft_grant / mint_nft),
--  случайной коробкой не выпадают (drop_chance = 0).
--  Запускать после v26. Повторный запуск безопасен.
-- ==========================================================

insert into nft_items (key, title, drop_chance, max_supply, kind, rarity, tradable, image_url) values
  ('crystal_flake', 'Кристалл снежинки',  0, null, 'collectible', 'rare',   true, 'christmas-nft-crystal-flake.png'),
  ('polar_wave',    'Полярная волна',     0, null, 'collectible', 'epic',   true, 'christmas-nft-polar-wave.png'),
  ('ornament_ball', 'Ёлочный шар',        0, null, 'collectible', 'common', true, 'christmas-nft-ornament-bauble.png'),
  ('swirl_candy',   'Леденцовая спираль', 0, null, 'collectible', 'common', true, 'christmas-nft-swirl-candy.png'),
  ('ice_gem',       'Ледяной самоцвет',   0, 300,  'collectible', 'mythic', true, 'christmas-nft-ice-gem.png'),
  ('star_spiral',   'Звёздная спираль',   0, null, 'collectible', 'epic',   true, 'christmas-nft-star-spiral.png')
on conflict (key) do update
  set image_url = excluded.image_url
  where nft_items.image_url is null;
