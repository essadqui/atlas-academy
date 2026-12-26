-- =====================================================================
--  Migration 007 – Attendance sheet (present / absent / late) per class and date
--  Run once in Supabase > SQL Editor (after migration 005). Safe to run again.
-- =====================================================================

create table if not exists public.attendance_records (
  id         uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.timetable_sessions (id) on delete cascade,
  student_id uuid not null references public.students (id) on delete cascade,
  class_date date not null,
  status     text not null check (status in ('present', 'absent', 'late')),
  note       text check (note is null or char_length(note) <= 200),
  marked_by  uuid default auth.uid() references auth.users (id) on delete set null,
  marked_at  timestamptz not null default now(),
  unique (session_id, student_id, class_date)
);
create index if not exists attendance_session_date_idx on public.attendance_records (session_id, class_date desc);
create index if not exists attendance_student_idx on public.attendance_records (student_id, class_date desc);

-- The database itself refuses nonsense: wrong weekday, future date, student not in that class.
create or replace function public.check_attendance_row()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_day smallint;
begin
  select day into v_day from public.timetable_sessions where id = new.session_id;
  if v_day is null then raise exception 'class_not_found'; end if;
  if (extract(isodow from new.class_date)::int - 1) <> v_day then raise exception 'wrong_weekday'; end if;
  if new.class_date > (now() at time zone 'Africa/Casablanca')::date then raise exception 'future_date'; end if;
  if tg_op = 'INSERT' and not exists (select 1 from public.students where id = new.student_id and session_id = new.session_id) then
    raise exception 'student_not_in_class';
  end if;
  new.marked_by := auth.uid();
  new.marked_at := now();
  return new;
end;
$$;
drop trigger if exists attendance_check on public.attendance_records;
create trigger attendance_check before insert or update on public.attendance_records
  for each row execute function public.check_attendance_row();

-- who may work on a class: office staff, or the teacher of that class
create or replace function public.can_manage_session(p_session uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_staff() or exists (
    select 1 from public.timetable_sessions s where s.id = p_session and s.teacher = public.my_teacher_name());
$$;
revoke all on function public.can_manage_session(uuid) from public;
grant execute on function public.can_manage_session(uuid) to authenticated;

alter table public.attendance_records enable row level security;
drop policy if exists "session access" on public.attendance_records;
create policy "session access" on public.attendance_records
  for all to authenticated using (public.can_manage_session(session_id)) with check (public.can_manage_session(session_id));
revoke all on public.attendance_records from anon;

-- the sheet: students of the class with their mark for that date
create or replace function public.attendance_roster(p_session uuid, p_date date)
returns table (student_id uuid, full_name text, status text, note text)
language sql stable security definer set search_path = public as $$
  select s.id, s.full_name, a.status, a.note
    from public.students s
    left join public.attendance_records a on a.student_id = s.id and a.session_id = p_session and a.class_date = p_date
   where s.session_id = p_session and s.status <> 'inactive' and public.can_manage_session(p_session)
   order by s.full_name;
$$;

-- save the whole sheet at once; a null/empty status clears the mark
create or replace function public.save_attendance(p_session uuid, p_date date, p_rows jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare r jsonb; v_status text; v_n integer := 0;
begin
  if not public.can_manage_session(p_session) then raise exception 'forbidden'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 100 then raise exception 'invalid_rows'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    v_status := nullif(btrim(coalesce(r ->> 'status', '')), '');
    if v_status is null then
      delete from public.attendance_records where session_id = p_session and class_date = p_date and student_id = (r ->> 'student_id')::uuid;
    else
      if v_status not in ('present', 'absent', 'late') then raise exception 'invalid_status'; end if;
      insert into public.attendance_records (session_id, student_id, class_date, status, note)
      values (p_session, (r ->> 'student_id')::uuid, p_date, v_status, nullif(left(btrim(coalesce(r ->> 'note', '')), 200), ''))
      on conflict (session_id, student_id, class_date) do update set status = excluded.status, note = excluded.note;
      v_n := v_n + 1;
    end if;
  end loop;
  return v_n;
end;
$$;

-- recent dates already recorded for a class (for the history strip)
create or replace function public.attendance_overview(p_session uuid, p_limit integer default 12)
returns table (class_date date, present integer, absent integer, late integer)
language sql stable security definer set search_path = public as $$
  select a.class_date,
         count(*) filter (where a.status = 'present')::int,
         count(*) filter (where a.status = 'absent')::int,
         count(*) filter (where a.status = 'late')::int
    from public.attendance_records a
   where a.session_id = p_session and public.can_manage_session(p_session)
   group by a.class_date order by a.class_date desc limit least(greatest(p_limit, 1), 60);
$$;

revoke all on function public.attendance_roster(uuid, date), public.save_attendance(uuid, date, jsonb), public.attendance_overview(uuid, integer) from public;
grant execute on function public.attendance_roster(uuid, date), public.save_attendance(uuid, date, jsonb), public.attendance_overview(uuid, integer) to authenticated;

do $$
begin
  begin alter publication supabase_realtime add table public.attendance_records; exception when duplicate_object then null; end;
end $$;

-- hardening: Supabase grants new functions to the anonymous role by default; these are for signed-in users only
revoke execute on function public.can_manage_session(uuid), public.attendance_roster(uuid, date),
  public.save_attendance(uuid, date, jsonb), public.attendance_overview(uuid, integer),
  public.exercise_students(), public.pending_submissions(), public.can_manage_course(text, text, text),
  public.my_teacher_name(), public.is_teacher() from anon;
