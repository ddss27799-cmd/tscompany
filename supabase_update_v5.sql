-- ==========================================================
--  QUIK — обновление v5: динозаврик (прокачки, лидерборд) и события
--  Запускать после v4. Можно запускать повторно.
-- ==========================================================

-- 1. ДИНОЗАВРИК -------------------------------------------------
create table if not exists dino_scores (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references profiles(id) on delete cascade,
  score      int not null check (score between 0 and 100000),
  created_at timestamptz not null default now()
);
create index if not exists dino_scores_user on dino_scores (user_id, score desc);

create table if not exists dino_upgrades (
  user_id     uuid not null references profiles(id) on delete cascade,
  upgrade_key text not null check (upgrade_key in ('jump','speed','shield')),
  level       int not null default 0 check (level between 0 and 3),
  primary key (user_id, upgrade_key)
);

alter table dino_scores   enable row level security;
alter table dino_upgrades enable row level security;
drop policy if exists "dino upgrades read own" on dino_upgrades;
create policy "dino upgrades read own" on dino_upgrades for select to authenticated
  using (user_id = auth.uid());
-- dino_scores напрямую не читается и не пишется: только через функции ниже

-- отправка результата забега (не чаще раза в 3 секунды)
create or replace function submit_dino_score(p_score int) returns int
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid();
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  if exists(select 1 from profiles where id = uid and banned) then raise exception 'Аккаунт заблокирован'; end if;
  if p_score is null or p_score < 0 or p_score > 100000 then raise exception 'Недопустимый счёт'; end if;
  if exists(select 1 from dino_scores where user_id = uid and created_at > now() - interval '3 seconds') then
    raise exception 'Слишком часто';
  end if;
  insert into dino_scores (user_id, score) values (uid, p_score);
  return (select max(score) from dino_scores where user_id = uid);
end $$;

-- глобальный лидерборд: лучший результат каждого игрока
create or replace function get_dino_leaderboard(p_limit int default 20)
returns table (player text, best int)
language sql stable security definer set search_path = public as $$
  select p.username::text, max(s.score)::int
  from dino_scores s join profiles p on p.id = s.user_id
  where p.banned = false
  group by p.username
  order by max(s.score) desc
  limit least(greatest(p_limit, 1), 50);
$$;

-- покупка улучшения за монеты (цена: база × (текущий уровень + 1), макс. уровень 3)
create or replace function buy_dino_upgrade(p_key text) returns int
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); cur int; base int; cost int; bal int;
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  if exists(select 1 from profiles where id = uid and banned) then raise exception 'Аккаунт заблокирован'; end if;
  if p_key not in ('jump','speed','shield') then raise exception 'Неизвестное улучшение'; end if;
  select coalesce((select level from dino_upgrades where user_id = uid and upgrade_key = p_key), 0) into cur;
  if cur >= 3 then raise exception 'Максимальный уровень'; end if;
  base := case when p_key = 'shield' then 80 else 50 end;
  cost := base * (cur + 1);
  select coins into bal from profiles where id = uid for update;
  if bal < cost then raise exception 'Не хватает монет: нужно %', cost; end if;
  perform set_config('quik.redeem', '1', true);   -- разрешаем списание баланса (см. guard_role)
  update profiles set coins = coins - cost where id = uid;
  insert into dino_upgrades (user_id, upgrade_key, level) values (uid, p_key, cur + 1)
    on conflict (user_id, upgrade_key) do update set level = excluded.level;
  return cur + 1;
end $$;

revoke all on function submit_dino_score(int) from public;
grant execute on function submit_dino_score(int) to authenticated;
revoke all on function get_dino_leaderboard(int) from public;
grant execute on function get_dino_leaderboard(int) to authenticated;
revoke all on function buy_dino_upgrade(text) from public;
grant execute on function buy_dino_upgrade(text) to authenticated;

-- 2. СОБЫТИЯ ----------------------------------------------------
create table if not exists events (
  id          uuid primary key default gen_random_uuid(),
  title       text not null check (char_length(title) between 1 and 120),
  body        text not null default '' check (char_length(body) <= 2000),
  starts_at   timestamptz not null,
  created_by  uuid references profiles(id) on delete set null,
  created_at  timestamptz not null default now()
);

create table if not exists event_signups (
  event_id   uuid not null references events(id) on delete cascade,
  user_id    uuid not null references profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (event_id, user_id)
);

alter table events        enable row level security;
alter table event_signups enable row level security;

drop policy if exists "events read"    on events;
drop policy if exists "events create"  on events;
drop policy if exists "events delete"  on events;
create policy "events read" on events for select to authenticated using (true);
create policy "events create" on events for insert to authenticated with check (is_owner() and created_by = auth.uid());
create policy "events delete" on events for delete to authenticated using (is_owner());

drop policy if exists "signups read"   on event_signups;
drop policy if exists "signups join"   on event_signups;
drop policy if exists "signups leave"  on event_signups;
create policy "signups read" on event_signups for select to authenticated using (true);
create policy "signups join" on event_signups for insert to authenticated
  with check (user_id = auth.uid() and not is_banned() and exists(select 1 from events e where e.id = event_id));
create policy "signups leave" on event_signups for delete to authenticated using (user_id = auth.uid());
