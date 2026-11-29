-- ==========================================================
--  QUIK — обновление v9: персональные API-токены
--  Токен = ключ для скриптов и ботов: читать и отправлять сообщения от имени аккаунта.
--  Права: 'read' (читать общий чат и свои личные) и 'send' (писать). Управлять токенами
--  токен не может. Хранится только хэш. Запускать после v8. Можно запускать повторно.
-- ==========================================================

create table if not exists api_tokens (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references profiles(id) on delete cascade,
  name         text not null check (char_length(name) between 1 and 40),
  token_hash   text not null unique,
  scopes       text[] not null check (scopes <@ array['read','send']::text[] and array_length(scopes,1) >= 1),
  created_at   timestamptz not null default now(),
  last_used_at timestamptz,
  expires_at   timestamptz,
  revoked      boolean not null default false
);
create table if not exists api_rate (
  token_id uuid not null references api_tokens(id) on delete cascade,
  minute   timestamptz not null,
  n        int not null default 0,
  primary key (token_id, minute)
);

alter table api_tokens enable row level security;
alter table api_rate   enable row level security;
drop policy if exists "api tokens own read" on api_tokens;
create policy "api tokens own read" on api_tokens for select to authenticated
  using (user_id = auth.uid());
-- api_rate без политик: только через функции

-- Проверка токена: действующий, с нужным правом, владелец не забанен, не больше 120 запросов в минуту
create or replace function api_auth(p_token text, p_scope text) returns uuid
language plpgsql security definer set search_path = public as $$
declare t api_tokens%rowtype; cnt int; m timestamptz := date_trunc('minute', now());
begin
  select * into t from api_tokens where token_hash = quik_hash(p_token);
  if not found or t.revoked then raise exception 'Токен недействителен'; end if;
  if t.expires_at is not null and t.expires_at < now() then raise exception 'Срок действия токена истёк'; end if;
  if not (p_scope = any(t.scopes)) then raise exception 'У токена нет права «%»', p_scope; end if;
  if exists(select 1 from profiles where id = t.user_id and banned) then raise exception 'Аккаунт заблокирован'; end if;
  insert into api_rate (token_id, minute, n) values (t.id, m, 1)
    on conflict (token_id, minute) do update set n = api_rate.n + 1
    returning n into cnt;
  if cnt > 120 then raise exception 'Слишком много запросов, попробуйте через минуту'; end if;
  update api_tokens set last_used_at = now() where id = t.id;
  return t.user_id;
end $$;

-- Создать токен (до 5 действующих на аккаунт). Строка токена возвращается один раз.
create or replace function create_api_token(p_name text, p_scopes text[], p_days int default null)
returns text language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); tok text;
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  if exists(select 1 from profiles where id = uid and banned) then raise exception 'Аккаунт заблокирован'; end if;
  if (select count(*) from api_tokens where user_id = uid and not revoked) >= 5 then
    raise exception 'Не больше 5 активных токенов';
  end if;
  if char_length(trim(p_name)) < 1 then raise exception 'Укажите название токена'; end if;
  if p_scopes is null or array_length(p_scopes,1) is null then raise exception 'Выберите права'; end if;
  tok := 'qk_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  insert into api_tokens (user_id, name, token_hash, scopes, expires_at)
    values (uid, trim(p_name), quik_hash(tok), p_scopes,
            case when p_days is null then null else now() + make_interval(days => p_days) end);
  return tok;
end $$;

create or replace function revoke_api_token(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update api_tokens set revoked = true where id = p_id and user_id = auth.uid();
  if not found then raise exception 'Токен не найден'; end if;
end $$;

-- Кто я (проверка токена)
create or replace function api_me(p_token text)
returns table (user_id uuid, username text, display_name text, role text)
language plpgsql security definer set search_path = public as $$
declare uid uuid;
begin
  uid := api_auth(p_token, 'read');
  return query select p.id, p.username, p.display_name, p.role from profiles p where p.id = uid;
end $$;

-- Последние сообщения: общий чат (p_with = null) или личный чат с логином
create or replace function api_get_messages(p_token text, p_with text default null, p_limit int default 50)
returns table (id uuid, sender text, body text, created_at timestamptz)
language plpgsql security definer set search_path = public as $$
declare uid uuid; other uuid;
begin
  uid := api_auth(p_token, 'read');
  if p_with is not null then
    select p.id into other from profiles p where lower(p.username) = lower(trim(p_with));
    if other is null then raise exception 'Пользователь не найден'; end if;
  end if;
  return query
    select m.id, s.username::text, m.body, m.created_at
    from messages m join profiles s on s.id = m.sender_id
    where (p_with is null and m.recipient_id is null)
       or (p_with is not null and ((m.sender_id = uid and m.recipient_id = other)
                                or (m.sender_id = other and m.recipient_id = uid)))
    order by m.created_at desc
    limit least(greatest(p_limit,1),100);
end $$;

-- Отправить сообщение: в общий чат (p_to = null) или личное (логин)
create or replace function api_send_message(p_token text, p_to text, p_body text) returns uuid
language plpgsql security definer set search_path = public as $$
declare uid uuid; other uuid; mid uuid;
begin
  uid := api_auth(p_token, 'send');
  if p_body is null or char_length(trim(p_body)) < 1 then raise exception 'Пустое сообщение'; end if;
  if p_to is not null then
    select p.id into other from profiles p where lower(p.username) = lower(trim(p_to));
    if other is null then raise exception 'Пользователь не найден'; end if;
  end if;
  insert into messages (sender_id, recipient_id, body)
    values (uid, other, left(p_body, 2000)) returning id into mid;
  return mid;
end $$;

-- Права на функции: токен — это credential, поэтому вызов разрешён anon и authenticated,
-- а проверка делается внутри функций
revoke all on function api_auth(text,text)                from public;
revoke all on function api_me(text)                        from public;
revoke all on function api_get_messages(text,text,int)     from public;
revoke all on function api_send_message(text,text,text)    from public;
revoke all on function create_api_token(text,text[],int)   from public, anon;
revoke all on function revoke_api_token(uuid)              from public, anon;
grant execute on function api_me(text)                     to anon, authenticated;
grant execute on function api_get_messages(text,text,int)  to anon, authenticated;
grant execute on function api_send_message(text,text,text) to anon, authenticated;
grant execute on function create_api_token(text,text[],int) to authenticated;
grant execute on function revoke_api_token(uuid)           to authenticated;
