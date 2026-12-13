-- ==========================================================
--  QUIK — обновление v7: картинки в мессенджерах, аватар мессенджера,
--  владелец мессенджера = аккаунт, который его создал.
--  Запускать после v6. Можно запускать повторно.
-- ==========================================================

-- 1. Картинки: приватное хранилище, доступ только участникам мессенджера
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('space-media', 'space-media', false, 5242880,
        array['image/png','image/jpeg','image/webp','image/gif'])
on conflict (id) do update set public = false, file_size_limit = 5242880,
  allowed_mime_types = excluded.allowed_mime_types;

-- структура путей: <space_id>/msg/<файл>  и  <space_id>/avatar/<файл>
drop policy if exists "space media read"   on storage.objects;
drop policy if exists "space media upload" on storage.objects;
drop policy if exists "space media delete" on storage.objects;

create policy "space media read" on storage.objects for select to authenticated
  using (bucket_id = 'space-media'
         and is_space_member(((storage.foldername(name))[1])::uuid));

create policy "space media upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'space-media'
    and case when (storage.foldername(name))[2] = 'avatar'
             then is_space_owner(((storage.foldername(name))[1])::uuid)
             else (storage.foldername(name))[2] = 'msg'
                  and is_space_member(((storage.foldername(name))[1])::uuid) end);

create policy "space media delete" on storage.objects for delete to authenticated
  using (bucket_id = 'space-media'
    and (owner_id = auth.uid()::text
         or is_space_owner(((storage.foldername(name))[1])::uuid)));

-- 2. Колонки
alter table spaces add column if not exists avatar_path text;
alter table space_messages add column if not exists image_path text;

-- сообщение: либо текст, либо картинка, либо и то и другое
alter table space_messages drop constraint if exists space_messages_body_check;
alter table space_messages drop constraint if exists space_msg_content;
alter table space_messages add constraint space_msg_content
  check (char_length(body) <= 2000 and (char_length(body) > 0 or image_path is not null));

-- картинка в сообщении должна лежать в папке этого мессенджера
drop policy if exists "space msgs write" on space_messages;
create policy "space msgs write" on space_messages for insert to authenticated
  with check (sender_id = auth.uid()
    and is_space_member(space_id)
    and (image_path is null or image_path like space_id::text || '/msg/%'));

-- 3. Владелец мессенджера = аккаунт, который его создал (владелец Quik)
drop function if exists create_space(text, text, text);
create or replace function create_space(p_name text, p_slug text) returns uuid
language plpgsql security definer set search_path = public as $$
declare sid uuid; s text := lower(trim(p_slug)); uid uuid := auth.uid();
begin
  if not is_owner() then raise exception 'Создавать мессенджеры может только владелец Quik'; end if;
  if s !~ '^[a-z0-9][a-z0-9-]{2,29}$' then raise exception 'Адрес: 3–30 латинских букв, цифр или дефис'; end if;
  if s in ('index','support','owner','reset','dino','events','space','connect','apps','admin','api','quik') then
    raise exception 'Этот адрес занят системой';
  end if;
  if char_length(trim(p_name)) < 2 then raise exception 'Название минимум 2 символа'; end if;
  insert into spaces (slug, name, owner_id, created_by)
    values (s, trim(p_name), uid, uid) returning id into sid;
  insert into space_members (space_id, user_id, role) values (sid, uid, 'owner');
  return sid;
end $$;

-- 4. Аватар мессенджера: ставит только его владелец, путь строго внутри его папки
create or replace function set_space_avatar(p_space uuid, p_path text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_space_owner(p_space) then raise exception 'Менять картинку может владелец мессенджера'; end if;
  if p_path is not null and p_path not like p_space::text || '/avatar/%' then
    raise exception 'Недопустимый путь картинки';
  end if;
  update spaces set avatar_path = p_path where id = p_space;
end $$;

revoke all on function create_space(text,text)   from public, anon;
revoke all on function set_space_avatar(uuid,text) from public, anon;
grant execute on function create_space(text,text)    to authenticated;
grant execute on function set_space_avatar(uuid,text) to authenticated;
