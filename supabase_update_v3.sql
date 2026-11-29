-- ==========================================================
--  QUIK — обновление v3: личный модератор для каждого обращения
--  Запускать после supabase_update_v2.sql. Можно запускать повторно.
-- ==========================================================

-- 1. Назначенный сотрудник
alter table support_tickets add column if not exists assigned_to uuid references profiles(id) on delete set null;
create index if not exists support_assigned on support_tickets (assigned_to);

-- 2. Выбираем модератора с наименьшим числом обращений (при отсутствии — админа или владельца)
create or replace function assign_support_ticket() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  select p.id into new.assigned_to
  from profiles p
  left join (select assigned_to, count(*) as c from support_tickets group by assigned_to) l
    on l.assigned_to = p.id
  where p.role in ('moderator','admin','owner') and p.banned = false and p.id <> new.user_id
  order by (p.role = 'moderator') desc, coalesce(l.c, 0), random()
  limit 1;
  return new;
end $$;

drop trigger if exists support_assign_trg on support_tickets;
create trigger support_assign_trg before insert on support_tickets
  for each row execute function assign_support_ticket();

-- 3. Модератор сразу становится другом пользователя (без заявки и подтверждения)
create or replace function befriend_assigned() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.assigned_to is not null then
    delete from friendships f
      where least(f.requester, f.addressee)    = least(new.assigned_to, new.user_id)
        and greatest(f.requester, f.addressee) = greatest(new.assigned_to, new.user_id);
    insert into friendships (requester, addressee, status)
      values (new.assigned_to, new.user_id, 'accepted');
  end if;
  return new;
end $$;

drop trigger if exists support_befriend_trg on support_tickets;
create trigger support_befriend_trg after insert on support_tickets
  for each row execute function befriend_assigned();

-- 4. Права: модератор видит и ведёт только свои обращения; админ и владелец — все
drop policy if exists "tickets read"  on support_tickets;
drop policy if exists "tickets close" on support_tickets;
create policy "tickets read" on support_tickets for select to authenticated
  using (user_id = auth.uid() or assigned_to = auth.uid() or is_admin_or_owner());
create policy "tickets close" on support_tickets for delete to authenticated
  using (assigned_to = auth.uid() or is_admin_or_owner());

drop policy if exists "support read"  on support_messages;
drop policy if exists "support write" on support_messages;
create policy "support read" on support_messages for select to authenticated
  using (
    exists(select 1 from support_tickets t where t.id = ticket_id and t.user_id = auth.uid())
    or (kind <> 'reset_link' and exists(
      select 1 from support_tickets t where t.id = ticket_id
        and (t.assigned_to = auth.uid() or is_admin_or_owner())))
  );
create policy "support write" on support_messages for insert to authenticated
  with check (
    sender_id = auth.uid() and kind = 'text' and exists(
      select 1 from support_tickets t where t.id = ticket_id
        and (t.user_id = auth.uid() or t.assigned_to = auth.uid() or is_admin_or_owner()))
  );
