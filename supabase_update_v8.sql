-- ==========================================================
--  QUIK — обновление v8: звонки в мессенджерах (аудио и видео)
--  Запускать после v7. Можно запускать повторно.
--  Медиа идёт напрямую между участниками (WebRTC). В базе хранятся только
--  список участников звонка и сигналы подключения. Звонить может только участник мессенджера.
-- ==========================================================

-- 1. Участники звонка (last_seen обновляется «пульсом», пропавших отсекаем)
create table if not exists call_participants (
  space_id  uuid not null references spaces(id) on delete cascade,
  user_id   uuid not null references profiles(id) on delete cascade,
  joined_at timestamptz not null default now(),
  last_seen timestamptz not null default now(),
  primary key (space_id, user_id)
);

-- 2. Сигналы WebRTC (offer / answer / ice) от одного участника другому
create table if not exists call_signals (
  id         bigint generated always as identity primary key,
  space_id   uuid not null references spaces(id) on delete cascade,
  from_id    uuid not null references profiles(id) on delete cascade,
  to_id      uuid not null references profiles(id) on delete cascade,
  kind       text not null check (kind in ('offer','answer','ice')),
  payload    jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists call_signals_to on call_signals (to_id, created_at);

alter table call_participants enable row level security;
alter table call_signals      enable row level security;

drop policy if exists "call parts read"        on call_participants;
drop policy if exists "call parts join"        on call_participants;
drop policy if exists "call parts update own"  on call_participants;
drop policy if exists "call parts leave"       on call_participants;
drop policy if exists "call sig read"          on call_signals;
drop policy if exists "call sig send"          on call_signals;
drop policy if exists "call sig delete"        on call_signals;

-- видеть участников может только участник мессенджера
create policy "call parts read" on call_participants for select to authenticated
  using (is_space_member(space_id));
-- войти в звонок — только участнику; в звонке не больше 8 активных человек
create policy "call parts join" on call_participants for insert to authenticated
  with check (user_id = auth.uid() and is_space_member(space_id)
    and (select count(*) from call_participants c
         where c.space_id = call_participants.space_id and c.last_seen > now() - interval '60 seconds') < 8);
create policy "call parts update own" on call_participants for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "call parts leave" on call_participants for delete to authenticated
  using (user_id = auth.uid() or is_space_owner(space_id));

-- сигнал получает только адресат, отправить может только участник звонка адресату-участнику
create policy "call sig read" on call_signals for select to authenticated
  using (to_id = auth.uid() and is_space_member(space_id));
create policy "call sig send" on call_signals for insert to authenticated
  with check (from_id = auth.uid() and is_space_member(space_id)
    and exists(select 1 from call_participants p
               where p.space_id = call_signals.space_id and p.user_id = call_signals.from_id)
    and exists(select 1 from call_participants p
               where p.space_id = call_signals.space_id and p.user_id = call_signals.to_id));
create policy "call sig delete" on call_signals for delete to authenticated
  using (from_id = auth.uid() or to_id = auth.uid());

-- 3. Старые сигналы удаляем сами (хранятся 10 минут)
create or replace function call_signals_gc() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from call_signals where created_at < now() - interval '10 minutes';
  return null;
end $$;
drop trigger if exists call_signals_gc_trg on call_signals;
create trigger call_signals_gc_trg after insert on call_signals
  for each statement execute function call_signals_gc();

-- 4. Realtime
do $$ begin
  alter publication supabase_realtime add table call_participants, call_signals;
exception when duplicate_object then null; end $$;
