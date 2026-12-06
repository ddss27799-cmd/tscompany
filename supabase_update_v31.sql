-- ==========================================================
--  QUIK — обновление v31: 3D-мир
--  • Блоки мира: строит только Создатель, видят все.
--  • Сброс мира (обнулить): удаляет все блоки. Игроков сбрасывает клиент по сигналу.
--  Запускать после v29. Повторный запуск безопасен.
-- ==========================================================

create table if not exists world_blocks (
  x           int not null check (x between -40 and 40),
  y           int not null check (y between 0 and 20),
  z           int not null check (z between -40 and 40),
  color       text not null default '#ff5d7a' check (char_length(color) <= 9),
  created_by  uuid references profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  primary key (x, y, z)
);

alter table world_blocks enable row level security;
drop policy if exists "world blocks read" on world_blocks;
create policy "world blocks read" on world_blocks for select to authenticated using (true);
-- записи только через функции ниже

create or replace function world_list_blocks() returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('x', x, 'y', y, 'z', z, 'color', color) order by y, x, z), '[]'::jsonb)
  from world_blocks;
$$;

create or replace function world_place_block(p_x int, p_y int, p_z int, p_color text) returns boolean language plpgsql security definer set search_path = public as $$
begin
  if not is_creator() then raise exception 'Строить может только Создатель'; end if;
  if p_y > 0 and not exists (select 1 from world_blocks where x = p_x and y = p_y - 1 and z = p_z) then
    raise exception 'Блок нельзя поставить в воздух';
  end if;
  insert into world_blocks (x, y, z, color, created_by)
    values (p_x, p_y, p_z, coalesce(nullif(p_color, ''), '#ff5d7a'), auth.uid())
    on conflict (x, y, z) do nothing;
  return true;
end $$;

create or replace function world_remove_block(p_x int, p_y int, p_z int) returns boolean language plpgsql security definer set search_path = public as $$
begin
  if not is_creator() then raise exception 'Убирать блоки может только Создатель'; end if;
  delete from world_blocks where x = p_x and y = p_y and z = p_z;
  return found;
end $$;

create or replace function world_clear() returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not is_creator() then raise exception 'Обнулять мир может только Создатель'; end if;
  delete from world_blocks;
  get diagnostics n = row_count;
  return n;
end $$;

grant execute on function world_list_blocks()                       to authenticated;
grant execute on function world_place_block(int, int, int, text)    to authenticated;
grant execute on function world_remove_block(int, int, int)         to authenticated;
grant execute on function world_clear()                             to authenticated;
