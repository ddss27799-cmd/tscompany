-- ==========================================================
-- v16: боты конструктора в Supabase
-- Бот хранит название, стартовый блок, страницу при открытии и набор блоков (jsonb).
-- Читать и менять может только владелец. Записи идут через функции (RPC).
-- Публикации в магазин здесь нет: бот виден только владельцу.
-- Запускать после supabase_update_v15.sql. Повторный запуск безопасен.
-- ==========================================================

create table if not exists bots (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null references profiles(id) on delete cascade,
  name        text not null default 'Новый бот' check (char_length(name) between 1 and 60),
  start_block text,
  open_page   text check (open_page is null or octet_length(open_page) <= 300000),
  blocks      jsonb not null default '{}'::jsonb
              check (jsonb_typeof(blocks) = 'object' and octet_length(blocks::text) <= 300000),
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists bots_owner_idx on bots (owner_id, updated_at desc);

alter table bots enable row level security;

-- Читать свои боты. Прямых insert/update/delete политик нет: только через функции ниже.
drop policy if exists "bots owner read" on bots;
create policy "bots owner read" on bots for select to authenticated
  using (owner_id = auth.uid());

-- Сохранить бота (создать или обновить свой).
create or replace function save_bot(
  p_id uuid, p_name text, p_start text, p_open_page text, p_blocks jsonb
) returns uuid
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); nid uuid := coalesce(p_id, gen_random_uuid());
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  if exists(select 1 from profiles where id = uid and banned) then
    raise exception 'Аккаунт заблокирован';
  end if;
  if char_length(trim(coalesce(p_name, ''))) < 1 or char_length(trim(p_name)) > 60 then
    raise exception 'Название от 1 до 60 символов';
  end if;
  if p_blocks is null or jsonb_typeof(p_blocks) <> 'object' then
    raise exception 'Неверный формат блоков';
  end if;
  if octet_length(p_blocks::text) > 300000 then
    raise exception 'Бот слишком большой (больше 300 КБ блоков)';
  end if;
  if p_open_page is not null and octet_length(p_open_page) > 300000 then
    raise exception 'Страница больше 300 КБ';
  end if;
  if (select count(*) from bots where owner_id = uid) >= 10
     and not exists(select 1 from bots where id = nid and owner_id = uid) then
    raise exception 'Не больше 10 ботов на аккаунт';
  end if;

  insert into bots (id, owner_id, name, start_block, open_page, blocks, updated_at)
    values (nid, uid, trim(p_name), p_start, p_open_page, p_blocks, now())
  on conflict (id) do update set
    name        = excluded.name,
    start_block = excluded.start_block,
    open_page   = excluded.open_page,
    blocks      = excluded.blocks,
    updated_at  = now()
  where bots.owner_id = uid;

  if not found then raise exception 'Бот не найден или принадлежит другому аккаунту'; end if;
  return nid;
end $$;

-- Удалить свой бот.
create or replace function delete_bot(p_id uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  delete from bots where id = p_id and owner_id = uid;
  if not found then raise exception 'Бот не найден'; end if;
end $$;

revoke all on function save_bot(uuid, text, text, text, jsonb) from public, anon;
revoke all on function delete_bot(uuid) from public, anon;
grant execute on function save_bot(uuid, text, text, text, jsonb) to authenticated;
grant execute on function delete_bot(uuid) to authenticated;
