-- ==========================================================
--  QUIK — обновление v4: подарочные коды, картинки аватаров
--  Запускать после v3. Можно запускать повторно.
-- ==========================================================

-- 1. Баланс монет (меняется только через подарочный код)
alter table profiles add column if not exists coins int not null default 0 check (coins >= 0);

-- 2. Правила профиля: баланс, роль, бан, журнал
create or replace function guard_role() returns trigger
language plpgsql security definer set search_path = public as $$
declare actor text;
begin
  select role into actor from profiles where id = auth.uid();

  if new.coins is distinct from old.coins and auth.uid() is not null
     and coalesce(current_setting('quik.redeem', true), '') <> '1' then
    raise exception 'Баланс меняется только через подарочный код';
  end if;

  if new.role is distinct from old.role then
    if auth.uid() is not null and actor is distinct from 'owner' then
      raise exception 'Менять роль может только владелец';
    end if;
    insert into audit_log (actor_id, target_id, action, value)
      values (auth.uid(), old.id, 'role', new.role);
  end if;

  if new.banned is distinct from old.banned then
    if auth.uid() is not null then
      if actor not in ('owner','admin') then
        raise exception 'Банить может только администрация';
      end if;
      if actor = 'admin' and old.role in ('owner','admin') then
        raise exception 'Администратор не может банить владельца или администратора';
      end if;
    end if;
    insert into audit_log (actor_id, target_id, action, value)
      values (auth.uid(), old.id, 'ban', new.banned::text);
  end if;

  if auth.uid() is not null and actor = 'admin' and auth.uid() <> old.id
     and (new.username, new.display_name, new.avatar, new.bio)
         is distinct from (old.username, old.display_name, old.avatar, old.bio) then
    raise exception 'Администратор может менять у других только бан';
  end if;

  return new;
end $$;

-- 3. Подарочные коды
create table if not exists gift_codes (
  code       text primary key check (code ~ '^[A-Z0-9]{10}$'),
  reward     int not null check (reward between 1 and 100000),
  max_uses   int not null default 1 check (max_uses >= 1),
  uses       int not null default 0,
  expires_at timestamptz,
  created_by uuid references profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
create table if not exists gift_redemptions (
  code        text not null references gift_codes(code) on delete cascade,
  user_id     uuid not null references profiles(id) on delete cascade,
  redeemed_at timestamptz not null default now(),
  primary key (code, user_id)
);

alter table gift_codes       enable row level security;
alter table gift_redemptions enable row level security;

drop policy if exists "gift codes owner read" on gift_codes;
create policy "gift codes owner read" on gift_codes for select to authenticated using (is_owner());
drop policy if exists "redemptions read" on gift_redemptions;
create policy "redemptions read" on gift_redemptions for select to authenticated
  using (user_id = auth.uid() or is_owner());
-- записи в эти таблицы идут только через функции ниже

-- 4. Создать код (только владелец)
create or replace function create_gift_code(p_reward int, p_max_uses int, p_days int default null)
returns text language plpgsql security definer set search_path = public as $$
declare c text := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
begin
  if not is_owner() then raise exception 'Создавать коды может только владелец'; end if;
  if p_reward is null or p_reward < 1 or p_reward > 100000 then raise exception 'Награда от 1 до 100000'; end if;
  if p_max_uses is null or p_max_uses < 1 then raise exception 'Активаций минимум 1'; end if;
  insert into gift_codes (code, reward, max_uses, expires_at, created_by)
  values (c, p_reward, p_max_uses,
          case when p_days is null then null else now() + make_interval(days => p_days) end,
          auth.uid());
  return c;
end $$;

-- 5. Активировать код (любой вошедший пользователь)
create or replace function redeem_gift_code(p_code text) returns int
language plpgsql security definer set search_path = public as $$
declare c gift_codes%rowtype; uid uuid := auth.uid(); bal int;
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  if exists(select 1 from profiles where id = uid and banned) then raise exception 'Аккаунт заблокирован'; end if;
  select * into c from gift_codes where code = upper(trim(p_code)) for update;
  if not found then raise exception 'Код не найден'; end if;
  if c.expires_at is not null and c.expires_at < now() then raise exception 'Срок действия кода истёк'; end if;
  if c.uses >= c.max_uses then raise exception 'Код уже использован'; end if;
  if exists(select 1 from gift_redemptions where code = c.code and user_id = uid) then
    raise exception 'Вы уже активировали этот код';
  end if;
  insert into gift_redemptions (code, user_id) values (c.code, uid);
  update gift_codes set uses = uses + 1 where code = c.code;
  perform set_config('quik.redeem', '1', true);
  update profiles set coins = coins + c.reward where id = uid returning coins into bal;
  return bal;
end $$;

revoke all on function create_gift_code(int, int, int) from public;
grant execute on function create_gift_code(int, int, int) to authenticated;
revoke all on function redeem_gift_code(text) from public;
grant execute on function redeem_gift_code(text) to authenticated;

-- 6. Картинки аватаров: каждый грузит только в свою папку, до 2 МБ
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', true, 2097152, array['image/png','image/jpeg','image/webp','image/gif'])
on conflict (id) do update set public = true, file_size_limit = 2097152,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "avatars upload own" on storage.objects;
drop policy if exists "avatars delete own" on storage.objects;
drop policy if exists "avatars read"       on storage.objects;
create policy "avatars upload own" on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "avatars delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "avatars read" on storage.objects for select to public
  using (bucket_id = 'avatars');

alter table profiles drop constraint if exists avatar_len;
alter table profiles add constraint avatar_len check (char_length(avatar) <= 300);

-- 7. Первый владелец назначается только здесь, из SQL Editor (не из приложения):
-- update profiles set role = 'owner' where lower(username) = 'логин_владельца';
