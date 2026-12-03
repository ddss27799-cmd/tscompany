-- ==========================================================
--  QUIK — обновление v13: Quik Invite (приглашения с тортом)
--  Владелец приглашения управляет им сам (своя строка по RLS).
--  Гости без входа видят только приглашение по ссылке и только для своего имени.
--  Список имён гостям не отдаётся. Запускать после v12. Можно запускать повторно.
-- ==========================================================

-- 1. Таблица приглашений --------------------------------------------------
create table if not exists invitations (
  id         uuid primary key default gen_random_uuid(),
  owner_id   uuid not null references auth.users(id) on delete cascade,
  slug       text not null unique default substr(replace(gen_random_uuid()::text, '-', ''), 1, 12),
  title      text not null default 'Приглашение' check (char_length(title) between 1 and 120),
  body       text not null check (char_length(body) between 1 and 2000),
  names      text[] not null default '{}' check (cardinality(names) between 1 and 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists invitations_owner_idx on invitations(owner_id);

alter table invitations enable row level security;

drop policy if exists "invite_owner_select" on invitations;
create policy "invite_owner_select" on invitations
  for select to authenticated using (owner_id = auth.uid());

drop policy if exists "invite_owner_insert" on invitations;
create policy "invite_owner_insert" on invitations
  for insert to authenticated
  with check (
    owner_id = auth.uid()
    and (select count(*) from invitations i where i.owner_id = auth.uid()) < 20
  );

drop policy if exists "invite_owner_update" on invitations;
create policy "invite_owner_update" on invitations
  for update to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());

drop policy if exists "invite_owner_delete" on invitations;
create policy "invite_owner_delete" on invitations
  for delete to authenticated using (owner_id = auth.uid());

-- Прямого доступа гостей к таблице нет: только через функции ниже.
revoke all on invitations from anon;

-- 2. Проверка, что приглашение существует ----------------------------------
create or replace function invite_check(p_slug text) returns boolean
language sql security definer set search_path = public stable as $$
  select exists(select 1 from invitations where slug = p_slug);
$$;

-- 3. Открыть приглашение для гостя по имени --------------------------------
-- Имя сравнивается без регистра и с учётом «ё» = «е».
-- Возвращает текст с подставленным именем, а сам список имён не отдаёт.
create or replace function invite_open(p_slug text, p_name text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  r invitations%rowtype;
  key text := lower(replace(trim(coalesce(p_name, '')), 'ё', 'е'));
  found_name text;
begin
  select * into r from invitations where slug = p_slug;
  if not found then
    return jsonb_build_object('status', 'not_found');
  end if;
  if char_length(key) = 0 then
    return jsonb_build_object('status', 'empty');
  end if;
  select x into found_name
    from unnest(r.names) as x
    where lower(replace(trim(x), 'ё', 'е')) = key
    limit 1;
  if found_name is null then
    return jsonb_build_object('status', 'not_in_list');
  end if;
  return jsonb_build_object(
    'status', 'ok',
    'name', found_name,
    'text', replace(r.body, '{name}', found_name)
  );
end $$;

revoke all on function invite_check(text) from public;
revoke all on function invite_open(text, text) from public;
grant execute on function invite_check(text) to anon, authenticated;
grant execute on function invite_open(text, text) to anon, authenticated;
