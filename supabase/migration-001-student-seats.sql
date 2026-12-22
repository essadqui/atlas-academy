-- =====================================================================
--  Migration 001 – keep class seat counts correct when a student is
--  deleted, deactivated, reactivated or moved to another class.
--  Run once in Supabase > SQL Editor (safe to run again).
-- =====================================================================
create or replace function public.sync_session_seats()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'DELETE' then
    if old.session_id is not null and old.status <> 'inactive' then
      update public.timetable_sessions set enrolled = greatest(enrolled - 1, 0) where id = old.session_id;
    end if;
    return old;
  end if;

  -- UPDATE: nothing to do unless the class or the active/inactive state changed
  if old.session_id is not distinct from new.session_id and (old.status = 'inactive') = (new.status = 'inactive') then
    return new;
  end if;
  if old.session_id is not null and old.status <> 'inactive' then
    update public.timetable_sessions set enrolled = greatest(enrolled - 1, 0) where id = old.session_id;
  end if;
  if new.session_id is not null and new.status <> 'inactive' then
    update public.timetable_sessions set enrolled = enrolled + 1 where id = new.session_id and enrolled < cap;
    if not found then raise exception 'session_full'; end if;
  end if;
  return new;
end;
$$;

drop trigger if exists students_sync_seats on public.students;
create trigger students_sync_seats after update or delete on public.students
  for each row execute function public.sync_session_seats();
