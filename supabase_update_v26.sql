-- ==========================================================
--  QUIK — обновление v26: «Новогодняя PT2»
--  • Игра закрыта для всех, кроме Создателя.
--  • Создатель открывает и закрывает игру в любую минуту (pt2_set_open).
--  • Очки и награды считаются на сервере, подарки выдаются через gift_boxes.
--  • Лидерборд: Создатель отмечается как «вне игры».
--  Запускать после всех предыдущих миграций. Повторный запуск безопасен.
-- ==========================================================

-- 1. Таблицы -------------------------------------------------
create table if not exists pt2_settings (
  id          int primary key default 1 check (id = 1),
  open        boolean not null default false,
  updated_at  timestamptz not null default now()
);
insert into pt2_settings (id, open) values (1, false) on conflict (id) do nothing;

create table if not exists pt2_scores (
  user_id  uuid primary key references profiles(id) on delete cascade,
  best     int not null default 0,
  plays    int not null default 0,
  last_at  timestamptz not null default now()
);

alter table pt2_settings enable row level security;
alter table pt2_scores   enable row level security;

drop policy if exists "pt2 settings read" on pt2_settings;
create policy "pt2 settings read" on pt2_settings for select to authenticated using (true);
drop policy if exists "pt2 scores read" on pt2_scores;
create policy "pt2 scores read" on pt2_scores for select to authenticated using (true);
-- записи идут только через функции ниже (security definer), прямой записи нет

-- 2. Состояние игры для текущего пользователя ----------------
create or replace function pt2_state() returns jsonb
language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); cr boolean; op boolean; mine int;
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  select role = 'creator' into cr from profiles where id = uid;
  select open into op from pt2_settings where id = 1;
  select best into mine from pt2_scores where user_id = uid;
  return jsonb_build_object(
    'open', coalesce(op, false),
    'is_creator', coalesce(cr, false),
    'available', coalesce(op, false) or coalesce(cr, false),
    'best', coalesce(mine, 0));
end $$;

-- 3. Открыть / закрыть игру: только Создатель -----------------
create or replace function pt2_set_open(p_open boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if not is_creator() then raise exception 'Открывать игру может только Создатель'; end if;
  update pt2_settings set open = p_open, updated_at = now() where id = 1;
  return jsonb_build_object('open', p_open);
end $$;

-- 4. Отправка результата -------------------------------------
-- Пороги: при первом достижении даётся подарок с шансом на NFT.
create or replace function pt2_submit(p_score int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  uid uuid := auth.uid();
  cr boolean; op boolean; prev int := 0; granted int := 0; i int;
  thr int[] := array[500, 1500, 3000, 6000];
  ch  numeric[] := array[0.02, 0.05, 0.10, 0.20];
begin
  if uid is null then raise exception 'Войдите в аккаунт'; end if;
  if exists (select 1 from profiles where id = uid and banned) then raise exception 'Аккаунт заблокирован'; end if;
  if p_score is null or p_score < 0 or p_score > 100000 then raise exception 'Некорректный счёт'; end if;
  select role = 'creator' into cr from profiles where id = uid;
  select open into op from pt2_settings where id = 1;
  if not (coalesce(op, false) or coalesce(cr, false)) then raise exception 'Игра закрыта'; end if;
  if exists (select 1 from pt2_scores where user_id = uid and last_at > now() - interval '2 seconds') then
    raise exception 'Слишком часто. Подождите пару секунд';
  end if;

  select best into prev from pt2_scores where user_id = uid;
  prev := coalesce(prev, 0);

  insert into pt2_scores (user_id, best, plays, last_at) values (uid, p_score, 1, now())
  on conflict (user_id) do update
    set best = greatest(pt2_scores.best, excluded.best),
        plays = pt2_scores.plays + 1,
        last_at = now();

  for i in 1..array_length(thr, 1) loop
    if prev < thr[i] and p_score >= thr[i] then
      insert into gift_boxes (user_id, source, nft_key, nft_chance, coins, created_by)
      values (uid, 'pt2', 'gift', ch[i], 0, uid);
      granted := granted + 1;
    end if;
  end loop;

  return jsonb_build_object('best', greatest(prev, p_score), 'prev_best', prev,
                            'boxes', granted, 'outside', coalesce(cr, false));
end $$;

-- 5. Лидерборд ------------------------------------------------
create or replace function pt2_leaderboard(p_limit int default 50)
returns table (username text, display_name text, best int, is_creator boolean, me boolean)
language sql stable security definer set search_path = public as $$
  select p.username, p.display_name, s.best, (p.role = 'creator'), (p.id = auth.uid())
  from pt2_scores s join profiles p on p.id = s.user_id
  where p.banned = false
  order by s.best desc, s.last_at asc
  limit greatest(1, least(p_limit, 100));
$$;

grant execute on function pt2_state()                 to authenticated;
grant execute on function pt2_set_open(boolean)       to authenticated;
grant execute on function pt2_submit(int)             to authenticated;
grant execute on function pt2_leaderboard(int)        to authenticated;
