-- ==========================================================
-- v14: вход через Quik без указания адреса сайта
-- Адрес возврата больше не нужно регистрировать: кнопка сама передаёт страницу,
-- с которой её нажали, и после входа пользователь возвращается туда.
-- Старые приложения не ломаются: если адрес был указан, он сохранён и
-- используется, когда кнопка его не передала.
-- Запускать после supabase_update_v13.sql. Повторный запуск безопасен.
-- ==========================================================

-- адрес возврата теперь необязателен
alter table quik_apps alter column redirect_uri drop not null;

-- новая версия: только название (старую с адресом убираем)
drop function if exists create_quik_app(text, text);

create or replace function create_quik_app(p_name text)
returns table (client_id uuid, client_secret text)
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); s text; nid uuid;
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  if exists(select 1 from profiles where id = uid and banned) then raise exception 'Аккаунт заблокирован'; end if;
  if (select count(*) from quik_apps where owner_id = uid) >= 5 then
    raise exception 'Не больше 5 приложений на аккаунт';
  end if;
  if char_length(trim(p_name)) < 2 or char_length(trim(p_name)) > 60 then
    raise exception 'Название от 2 до 60 символов';
  end if;
  s := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into quik_apps (owner_id, name, redirect_uri, secret_hash)
    values (uid, trim(p_name), null, quik_hash(s)) returning id into nid;
  return query select nid, s;
end $$;

revoke all on function create_quik_app(text) from public, anon;
grant execute on function create_quik_app(text) to authenticated;
