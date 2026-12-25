-- =====================================================================
--  Migration 005 – Teacher logins + "to grade" notifications
--  Run once in Supabase > SQL Editor (after migration 003 and 004). Safe to run again.
--
--  A teacher account sees ONLY: the Exercises page for the classes they teach
--  (their students' names and phone numbers, the exercises, the answers).
--  No payments, no reports, no settings, no other teachers' classes.
-- =====================================================================

-- 1. staff can now be teachers, linked to a row of public.teachers
alter table public.staff add column if not exists teacher_id uuid references public.teachers (id) on delete set null;
alter table public.staff drop constraint if exists staff_role_check;
alter table public.staff add constraint staff_role_check check (role in ('admin', 'staff', 'teacher'));

-- 2. is_staff() now means "admin or staff" (office people). Every existing policy uses it,
--    so teachers automatically lose access to everything not granted below.
create or replace function public.is_staff()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.staff where user_id = auth.uid() and role in ('admin', 'staff'));
$$;

create or replace function public.is_teacher()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.staff where user_id = auth.uid() and role = 'teacher' and teacher_id is not null);
$$;

create or replace function public.my_teacher_name()
returns text language sql stable security definer set search_path = public as $$
  select t.full_name from public.staff s join public.teachers t on t.id = s.teacher_id
   where s.user_id = auth.uid() and s.role = 'teacher';
$$;

-- a teacher teaches a course when one of their classes has the same title + track + level
create or replace function public.can_manage_course(p_title text, p_track text, p_level text)
returns boolean language sql stable security definer set search_path = public as $$
  select public.is_staff() or exists (
    select 1 from public.timetable_sessions s
     where s.teacher = public.my_teacher_name() and s.title = p_title and s.track = p_track
       and coalesce(s.level, '') = coalesce(p_level, ''));
$$;

revoke all on function public.is_teacher(), public.my_teacher_name(), public.can_manage_course(text, text, text) from public;
grant execute on function public.is_teacher(), public.my_teacher_name(), public.can_manage_course(text, text, text) to authenticated;

-- 3. everyone can read their own staff row (the app needs the role after login)
drop policy if exists "read own row" on public.staff;
create policy "read own row" on public.staff for select to authenticated using (user_id = auth.uid());

-- 4. teachers can see (not change) the classes they teach
drop policy if exists "teacher reads own classes" on public.timetable_sessions;
create policy "teacher reads own classes" on public.timetable_sessions
  for select to authenticated using (teacher = public.my_teacher_name());

-- 5. exercises, links and answers: office staff = everything, teacher = own courses only
drop policy if exists "staff full access" on public.exercises;
drop policy if exists "course access" on public.exercises;
create policy "course access" on public.exercises
  for all to authenticated
  using (public.can_manage_course(course_title, track, level))
  with check (public.can_manage_course(course_title, track, level));

drop policy if exists "staff full access" on public.exercise_deliveries;
drop policy if exists "course access" on public.exercise_deliveries;
create policy "course access" on public.exercise_deliveries
  for all to authenticated
  using (exists (select 1 from public.exercises e where e.id = exercise_id))
  with check (exists (select 1 from public.exercises e where e.id = exercise_id));

drop policy if exists "staff full access" on public.exercise_submissions;
drop policy if exists "course access" on public.exercise_submissions;
create policy "course access" on public.exercise_submissions
  for all to authenticated
  using (exists (select 1 from public.exercise_deliveries d where d.id = delivery_id))
  with check (exists (select 1 from public.exercise_deliveries d where d.id = delivery_id));

-- 6. the students the caller may send exercises to (no fees, no payments – only what the page needs)
create or replace function public.exercise_students()
returns table (id uuid, full_name text, phone text, session_id uuid, status text)
language sql stable security definer set search_path = public as $$
  select s.id, s.full_name, s.phone, s.session_id, s.status
    from public.students s
   where s.session_id is not null and s.status <> 'inactive'
     and (public.is_staff() or exists (
           select 1 from public.timetable_sessions t where t.id = s.session_id and t.teacher = public.my_teacher_name()));
$$;
revoke all on function public.exercise_students() from public;
grant execute on function public.exercise_students() to authenticated;

-- 7. notification bell: answers waiting for a grade (office staff: all, teacher: own courses)
create or replace function public.pending_submissions()
returns table (delivery_id uuid, exercise_id uuid, student_name text, course_title text, exercise_title text, submitted_at timestamptz)
language sql stable security definer set search_path = public as $$
  select x.delivery_id, e.id, s.full_name, e.course_title, e.title, x.submitted_at
    from public.exercise_submissions x
    join public.exercise_deliveries d on d.id = x.delivery_id
    join public.exercises e on e.id = d.exercise_id
    join public.students s on s.id = d.student_id
   where x.graded_at is null and public.can_manage_course(e.course_title, e.track, e.level)
   order by x.submitted_at desc
   limit 50;
$$;
revoke all on function public.pending_submissions() from public;
grant execute on function public.pending_submissions() to authenticated;

-- 8. staff management: teachers are linked to a teacher record
drop function if exists public.list_staff();
create or replace function public.list_staff()
returns table (user_id uuid, email text, role text, created_at timestamptz, teacher_id uuid, teacher_name text)
language sql stable security definer set search_path = public as $$
  select s.user_id, u.email::text, s.role, s.created_at, s.teacher_id, t.full_name
    from public.staff s join auth.users u on u.id = s.user_id left join public.teachers t on t.id = s.teacher_id
   where public.is_admin()
   order by s.created_at;
$$;

drop function if exists public.add_staff(text, text);
create or replace function public.add_staff(p_email text, p_role text default 'staff', p_teacher uuid default null)
returns void language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  if p_role not in ('admin', 'staff', 'teacher') then raise exception 'invalid_role'; end if;
  if p_role = 'teacher' and (p_teacher is null or not exists (select 1 from public.teachers where id = p_teacher)) then raise exception 'teacher_required'; end if;
  select id into v from auth.users where lower(email) = lower(btrim(p_email));
  if v is null then raise exception 'user_not_found'; end if;
  insert into public.staff (user_id, role, teacher_id) values (v, p_role, case when p_role = 'teacher' then p_teacher end)
  on conflict (user_id) do update set role = excluded.role, teacher_id = excluded.teacher_id;
end;
$$;
revoke all on function public.list_staff() from public;
revoke all on function public.add_staff(text, text, uuid) from public;
grant execute on function public.list_staff() to authenticated;
grant execute on function public.add_staff(text, text, uuid) to authenticated;
