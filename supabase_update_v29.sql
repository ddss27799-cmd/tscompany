-- ==========================================================
--  QUIK — обновление v29: фразы для помощника поддержки
--  • Создатель сам пишет фразы: по ключевым словам бот отвечает нужным текстом.
--  • В тексте можно использовать теги {name}, {coins}, {crystals} и т.д. (см. список в кабинете).
--  • Читать фразы могут все, менять — только Создатель.
--  Запускать после v28. Повторный запуск безопасен.
-- ==========================================================

create table if not exists support_phrases (
  id          uuid primary key default gen_random_uuid(),
  triggers    text[] not null check (array_length(triggers, 1) between 1 and 10),
  reply       text not null check (char_length(reply) between 1 and 1000),
  active      boolean not null default true,
  created_by  uuid references profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

alter table support_phrases enable row level security;
drop policy if exists "support phrases read" on support_phrases;
create policy "support phrases read" on support_phrases for select to authenticated
  using (active or is_creator());
-- изменения только через функции ниже

-- 1. Список фраз: всем — активные, Создателю — все -------------
create or replace function support_phrases_list() returns jsonb language plpgsql security definer set search_path = public as $$
declare v jsonb;
begin
  if auth.uid() is null then raise exception 'Войдите в аккаунт'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', id, 'triggers', triggers, 'reply', reply, 'active', active)
         order by created_at), '[]'::jsonb)
    into v
    from support_phrases
    where active or is_creator();
  return v;
end $$;

-- 2. Создать или изменить фразу (только Создатель) -------------
create or replace function support_phrase_save(p_id uuid, p_triggers text[], p_reply text, p_active boolean) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid; t text; v_count int; v_clean text[] := '{}';
begin
  if not is_creator() then raise exception 'Фразы помощника пишет только Создатель'; end if;
  if p_triggers is null or array_length(p_triggers, 1) is null then raise exception 'Укажите хотя бы одно слово'; end if;
  foreach t in array p_triggers loop
    t := trim(t);
    if char_length(t) = 0 then continue; end if;
    if char_length(t) > 60 then raise exception 'Слово длиннее 60 символов'; end if;
    v_clean := array_append(v_clean, lower(t));
  end loop;
  if array_length(v_clean, 1) is null then raise exception 'Укажите хотя бы одно слово'; end if;
  if array_length(v_clean, 1) > 10 then raise exception 'Не больше 10 слов в одной фразе'; end if;
  if char_length(trim(coalesce(p_reply, ''))) = 0 then raise exception 'Напишите ответ'; end if;
  if char_length(p_reply) > 1000 then raise exception 'Ответ длиннее 1000 символов'; end if;

  if p_id is null then
    select count(*) into v_count from support_phrases;
    if v_count >= 200 then raise exception 'Лимит 200 фраз'; end if;
    insert into support_phrases (triggers, reply, active, created_by)
      values (v_clean, p_reply, coalesce(p_active, true), auth.uid())
      returning id into v_id;
  else
    update support_phrases set triggers = v_clean, reply = p_reply,
      active = coalesce(p_active, active), updated_at = now()
      where id = p_id returning id into v_id;
    if not found then raise exception 'Фраза не найдена'; end if;
  end if;
  return v_id;
end $$;

-- 3. Удалить фразу (только Создатель) --------------------------
create or replace function support_phrase_delete(p_id uuid) returns boolean language plpgsql security definer set search_path = public as $$
begin
  if not is_creator() then raise exception 'Фразы помощника пишет только Создатель'; end if;
  delete from support_phrases where id = p_id;
  return found;
end $$;

grant execute on function support_phrases_list()                              to authenticated;
grant execute on function support_phrase_save(uuid, text[], text, boolean)    to authenticated;
grant execute on function support_phrase_delete(uuid)                         to authenticated;
