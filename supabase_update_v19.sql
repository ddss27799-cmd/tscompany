-- ==========================================================
--  QUIK — обновление v19
--  Подарки и NFT можно отправить другому человеку: он получит их
--  и увидит карточку в чате. Инвентарь NFT и подарков.
--  Запускать после v18. Повторный запуск безопасен.
-- ==========================================================

-- 1. История передач -------------------------------------------------
create table if not exists gift_transfers (
  id         uuid primary key default gen_random_uuid(),
  from_id    uuid references profiles(id) on delete set null,
  to_id      uuid references profiles(id) on delete set null,
  kind       text not null check (kind in ('box', 'nft')),
  item_id    uuid not null,
  created_at timestamptz not null default now()
);
alter table gift_transfers enable row level security;
drop policy if exists "transfers own read" on gift_transfers;
create policy "transfers own read" on gift_transfers for select to authenticated
  using (from_id = auth.uid() or to_id = auth.uid());

-- 2. Отправить подарок или NFT другому пользователю -----------------
-- Передаётся только то, что принадлежит отправителю.
-- Сообщение в чате строится на сервере из данных базы (клиент текст карточки не задаёт).
create or replace function send_gift_to(p_kind text, p_id uuid, p_to text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid(); v_to profiles%rowtype;
  b gift_boxes%rowtype; n user_nfts%rowtype; v_body text;
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  if exists(select 1 from profiles where id = uid and banned) then raise exception 'Аккаунт заблокирован'; end if;

  select * into v_to from profiles
    where lower(username) = lower(trim(coalesce(p_to, ''))) and banned = false;
  if not found then raise exception 'Пользователь не найден'; end if;
  if v_to.id = uid then raise exception 'Нельзя отправить самому себе'; end if;

  if p_kind = 'box' then
    select * into b from gift_boxes where id = p_id and user_id = uid and opened_at is null for update;
    if not found then raise exception 'Подарок не найден или уже открыт'; end if;
    update gift_boxes set user_id = v_to.id where id = p_id;
    v_body := '[[gift|' || p_id::text || '|' || b.nft_key || '|' || round(b.nft_chance * 100, 2)::text || ']]';
  elsif p_kind = 'nft' then
    select * into n from user_nfts where id = p_id and user_id = uid for update;
    if not found then raise exception 'NFT не найден'; end if;
    update user_nfts set user_id = v_to.id where id = p_id;
    v_body := '[[nft|' || n.item_key || '|' || n.serial::text || '|' || p_id::text || ']]';
  else
    raise exception 'Неизвестный тип';
  end if;

  insert into gift_transfers (from_id, to_id, kind, item_id) values (uid, v_to.id, p_kind, p_id);
  insert into messages (sender_id, recipient_id, body) values (uid, v_to.id, v_body);
  return jsonb_build_object('to', v_to.username);
end $$;

-- 3. Инвентарь NFT -----------------------------------------------------
create or replace function nft_inventory() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare uid uuid := auth.uid(); v_out jsonb;
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'id', n.id, 'key', n.item_key, 'title', i.title, 'serial', n.serial, 'at', n.obtained_at)
      order by n.obtained_at desc), '[]'::jsonb)
    into v_out
    from user_nfts n join nft_items i on i.key = n.item_key
    where n.user_id = uid;
  return v_out;
end $$;

-- 4. Права ---------------------------------------------------------------
revoke all on function send_gift_to(text, uuid, text) from public, anon;
revoke all on function nft_inventory()                from public, anon;
grant execute on function send_gift_to(text, uuid, text) to authenticated;
grant execute on function nft_inventory()                to authenticated;
