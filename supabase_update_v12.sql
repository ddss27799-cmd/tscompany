-- ==========================================================
--  QUIK — обновление v12: владелец может купить свой товар
--  Только роль owner. Обычный продавец по-прежнему не может купить собственный товар.
--  Запускать после v11. Можно запускать повторно.
-- ==========================================================

create or replace function order_listing(p_listing uuid) returns text
language plpgsql security definer set search_path = public as $$
declare uid uuid := market_me(); l market_listings%rowtype; code text; oid uuid; buyer_name text;
begin
  select * into l from market_listings where id = p_listing for update;
  if not found or l.status <> 'active' then raise exception 'Товар уже недоступен'; end if;
  -- свой товар можно оформить только владельцу Quik
  if l.seller_id = uid and not exists(select 1 from profiles where id = uid and role = 'owner') then
    raise exception 'Нельзя купить свой товар';
  end if;
  select username into buyer_name from profiles where id = uid;
  code := market_code();
  insert into market_orders (listing_id, buyer_id, seller_id, title, price_text, buyer_code_hash)
    values (l.id, uid, l.seller_id, l.title, l.price_text, quik_hash(code))
    returning id into oid;
  update market_listings set status = 'reserved' where id = l.id;
  insert into market_events (user_id, order_id, text) values
    (l.seller_id, oid, 'Новый заказ: ' || l.title || ' · покупатель @' || buyer_name),
    (uid, oid, 'Заказ оформлен: ' || l.title || '. Ожидайте отправки от продавца.');
  return code;
end $$;

revoke all on function order_listing(uuid) from public, anon;
grant execute on function order_listing(uuid) to authenticated;
