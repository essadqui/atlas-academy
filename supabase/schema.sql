-- =====================================================================
--  Atlas Academy – database schema (PostgreSQL / Supabase)
--  Run once in: Supabase Dashboard > SQL Editor > New query > Run
-- =====================================================================

create extension if not exists pgcrypto;
create extension if not exists btree_gist;   -- needed for the no-double-booking constraints

-- ---------------------------------------------------------------------
-- 1. Staff allow-list: only users listed here can read/write school data
-- ---------------------------------------------------------------------
create table if not exists public.staff (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  role       text not null default 'staff' check (role in ('admin', 'staff')),
  created_at timestamptz not null default now()
);

create or replace function public.is_staff()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.staff where user_id = auth.uid());
$$;

-- ---------------------------------------------------------------------
-- 2. timetable_sessions
-- ---------------------------------------------------------------------
create table if not exists public.timetable_sessions (
  id         uuid primary key default gen_random_uuid(),
  title      text not null check (char_length(title) between 1 and 120),
  track      text not null check (track in ('German', 'French', 'English', 'Spanish', 'Web Dev')),
  level      text check (level in ('A1', 'A2', 'B1', 'B2', 'C1', 'C2')),
  teacher    text not null check (char_length(teacher) between 2 and 80),
  room       smallint not null check (room between 1 and 6),
  day        smallint not null check (day between 0 and 5),              -- 0 = Monday ... 5 = Saturday
  start_min  smallint not null check (start_min between 480 and 1170),   -- minutes after midnight (08:00 - 19:30)
  dur_min    smallint not null check (dur_min between 30 and 240),
  cap        smallint not null check (cap between 1 and 60),
  enrolled   smallint not null default 0 check (enrolled >= 0),
  price_mad  integer  not null default 600 check (price_mad >= 0),       -- monthly price
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  constraint enrolled_within_capacity check (enrolled <= cap),
  constraint ends_by_20h check (start_min + dur_min <= 1200),
  -- the database itself refuses double bookings (the UI also warns beforehand)
  constraint no_room_overlap exclude using gist (
    room with =, day with =, (int4range(start_min::int, (start_min + dur_min)::int)) with &&
  ),
  constraint no_teacher_overlap exclude using gist (
    teacher with =, day with =, (int4range(start_min::int, (start_min + dur_min)::int)) with &&
  )
);
create index if not exists timetable_sessions_track_idx on public.timetable_sessions (track);

-- ---------------------------------------------------------------------
-- 3. students
-- ---------------------------------------------------------------------
create table if not exists public.students (
  id            uuid primary key default gen_random_uuid(),
  full_name     text not null check (char_length(full_name) between 2 and 100),
  phone         text not null check (phone ~ '^\+?[0-9 ()-]{8,20}$'),
  language      text,                                   -- German, French, English, Spanish, Web Dev
  level         text check (level in ('A1', 'A2', 'B1', 'B2', 'C1', 'C2')),
  track         text not null,                          -- label shown in the UI, e.g. "German B1"
  session_id    uuid references public.timetable_sessions (id) on delete set null,
  status        text not null default 'pending' check (status in ('pending', 'active', 'inactive')),
  tuition_fee   numeric(10, 2) not null default 0 check (tuition_fee >= 0),
  due_date      date,
  source        text not null default 'staff' check (source in ('staff', 'placement_test')),
  registered_at timestamptz not null default now(),
  created_by    uuid default auth.uid()
);
create index if not exists students_registered_idx on public.students (registered_at desc);
create index if not exists students_phone_idx on public.students (phone);

-- ---------------------------------------------------------------------
-- 4. payments
-- ---------------------------------------------------------------------
create table if not exists public.payments (
  id         uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.students (id) on delete cascade,
  amount     numeric(10, 2) not null check (amount > 0),
  method     text not null default 'cash' check (method in ('cash', 'card', 'transfer')),
  note       text,
  paid_at    timestamptz not null default now(),
  created_by uuid default auth.uid()
);
create index if not exists payments_student_idx on public.payments (student_id);
create index if not exists payments_paid_at_idx on public.payments (paid_at desc);

-- first payment automatically activates a pending student
create or replace function public.activate_student_on_payment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.students set status = 'active' where id = new.student_id and status = 'pending';
  return new;
end;
$$;
drop trigger if exists payments_activate_student on public.payments;
create trigger payments_activate_student after insert on public.payments
  for each row execute function public.activate_student_on_payment();

-- ---------------------------------------------------------------------
-- 5. placement_results
-- ---------------------------------------------------------------------
create table if not exists public.placement_results (
  id              uuid primary key default gen_random_uuid(),
  student_id      uuid references public.students (id) on delete set null,
  full_name       text not null,
  phone           text not null,
  language        text not null,
  cefr_level      text not null check (cefr_level in ('A1', 'A2', 'B1', 'B2', 'C1', 'C2')),
  confidence      smallint check (confidence between 0 and 100),
  grammar_score   smallint check (grammar_score between 0 and 100),
  vocabulary_score smallint check (vocabulary_score between 0 and 100),
  writing_score   smallint check (writing_score between 0 and 100),
  mcq_score       smallint check (mcq_score between 0 and 100),
  feedback        text,
  writing_sample  text,
  ai_graded       boolean not null default false,
  created_at      timestamptz not null default now()
);
create index if not exists placement_results_created_idx on public.placement_results (created_at desc);

-- ---------------------------------------------------------------------
-- 6. View: students + paid amount + payment status (respects RLS)
--    Paid | Partial | Pending | Overdue
-- ---------------------------------------------------------------------
create or replace view public.students_overview
with (security_invoker = true) as
select
  s.*,
  coalesce(p.paid, 0)::numeric(10, 2) as paid,
  case
    when s.tuition_fee <= 0 or coalesce(p.paid, 0) >= s.tuition_fee then 'Paid'
    when coalesce(p.paid, 0) > 0 and (s.due_date is null or s.due_date >= current_date) then 'Partial'
    when coalesce(p.paid, 0) > 0 then 'Overdue'
    when s.due_date is not null and s.due_date < current_date then 'Overdue'
    else 'Pending'
  end as payment_status
from public.students s
left join (select student_id, sum(amount) as paid from public.payments group by student_id) p
  on p.student_id = s.id;

-- ---------------------------------------------------------------------
-- 7. Row Level Security
--    Staff: full access.  Anonymous visitors: NO direct table access.
--    (The public placement test only talks to the RPC functions in section 8.)
-- ---------------------------------------------------------------------
alter table public.staff              enable row level security;
alter table public.timetable_sessions enable row level security;
alter table public.students           enable row level security;
alter table public.payments           enable row level security;
alter table public.placement_results  enable row level security;

drop policy if exists "read own staff row" on public.staff;
create policy "read own staff row" on public.staff
  for select to authenticated using (user_id = auth.uid());

drop policy if exists "staff full access" on public.timetable_sessions;
create policy "staff full access" on public.timetable_sessions
  for all to authenticated using (public.is_staff()) with check (public.is_staff());

drop policy if exists "staff full access" on public.students;
create policy "staff full access" on public.students
  for all to authenticated using (public.is_staff()) with check (public.is_staff());

drop policy if exists "staff full access" on public.payments;
create policy "staff full access" on public.payments
  for all to authenticated using (public.is_staff()) with check (public.is_staff());

drop policy if exists "staff full access" on public.placement_results;
create policy "staff full access" on public.placement_results
  for all to authenticated using (public.is_staff()) with check (public.is_staff());

revoke all on public.staff, public.timetable_sessions, public.students,
              public.payments, public.placement_results, public.students_overview from anon;
grant select on public.students_overview to authenticated;

-- ---------------------------------------------------------------------
-- 8. Public RPC functions for the placement test (SECURITY DEFINER = they
--    validate input and touch only what they must)
-- ---------------------------------------------------------------------

-- 8a. open groups for a language (no teacher names, no student data)
create or replace function public.list_open_sessions(p_track text)
returns table (
  id uuid, title text, track text, level text,
  day smallint, start_min smallint, dur_min smallint,
  seats_left integer, price_mad integer
)
language sql
stable
security definer
set search_path = public
as $$
  select s.id, s.title, s.track, s.level, s.day, s.start_min, s.dur_min,
         (s.cap - s.enrolled)::int, s.price_mad
  from public.timetable_sessions s
  where s.track = p_track and s.enrolled < s.cap
  order by s.level nulls last, s.day, s.start_min
  limit 30;
$$;

-- 8b. store a finished placement test (lead + scores)
create or replace function public.save_placement_result(
  p_full_name text, p_phone text, p_language text, p_cefr text,
  p_confidence int, p_grammar int, p_vocabulary int, p_writing int, p_mcq int,
  p_feedback text, p_sample text, p_ai boolean
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare v_id uuid;
begin
  p_full_name := btrim(coalesce(p_full_name, ''));
  p_phone     := btrim(coalesce(p_phone, ''));
  if char_length(p_full_name) not between 2 and 100 then raise exception 'invalid_name'; end if;
  if p_phone !~ '^\+?[0-9 ()-]{8,20}$' then raise exception 'invalid_phone'; end if;
  if p_cefr not in ('A1', 'A2', 'B1', 'B2', 'C1', 'C2') then raise exception 'invalid_level'; end if;

  insert into public.placement_results
    (full_name, phone, language, cefr_level, confidence, grammar_score, vocabulary_score,
     writing_score, mcq_score, feedback, writing_sample, ai_graded)
  values
    (p_full_name, p_phone, left(p_language, 30), p_cefr,
     least(100, greatest(0, p_confidence)), least(100, greatest(0, p_grammar)),
     least(100, greatest(0, p_vocabulary)), least(100, greatest(0, p_writing)),
     least(100, greatest(0, p_mcq)), left(p_feedback, 1000), left(p_sample, 2000),
     coalesce(p_ai, false))
  returning id into v_id;
  return v_id;
end;
$$;

-- 8c. enroll: inserts the student AND increments the seat counter atomically
create or replace function public.enroll_student(
  p_full_name text, p_phone text, p_language text, p_level text,
  p_session_id uuid default null, p_result_id uuid default null
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_session public.timetable_sessions%rowtype;
  v_student uuid;
  v_fee     numeric := 0;
  v_track   text;
begin
  p_full_name := btrim(coalesce(p_full_name, ''));
  p_phone     := btrim(coalesce(p_phone, ''));
  if char_length(p_full_name) not between 2 and 100 then raise exception 'invalid_name'; end if;
  if p_phone !~ '^\+?[0-9 ()-]{8,20}$' then raise exception 'invalid_phone'; end if;

  if p_session_id is not null then
    if exists (select 1 from public.students where phone = p_phone and session_id = p_session_id and status <> 'inactive') then
      raise exception 'already_enrolled';
    end if;
    update public.timetable_sessions
       set enrolled = enrolled + 1
     where id = p_session_id and enrolled < cap
    returning * into v_session;
    if not found then raise exception 'session_full'; end if;
    v_fee := v_session.price_mad * 3;                      -- 3-month term
  end if;

  v_track := btrim(coalesce(p_language, v_session.track, '') || ' ' || coalesce(p_level, v_session.level, ''));
  if v_track = '' then v_track := 'Unassigned'; end if;

  insert into public.students (full_name, phone, language, level, track, session_id, status,
                               tuition_fee, due_date, source)
  values (p_full_name, p_phone, p_language, p_level, v_track, p_session_id, 'pending',
          v_fee, current_date + 14, 'placement_test')
  returning id into v_student;

  if p_result_id is not null then
    update public.placement_results set student_id = v_student
     where id = p_result_id and student_id is null;
  end if;
  return v_student;
end;
$$;

revoke all on function public.list_open_sessions(text) from public;
revoke all on function public.save_placement_result(text, text, text, text, int, int, int, int, int, text, text, boolean) from public;
revoke all on function public.enroll_student(text, text, text, text, uuid, uuid) from public;
revoke all on function public.is_staff() from public;
grant execute on function public.list_open_sessions(text) to anon, authenticated;
grant execute on function public.save_placement_result(text, text, text, text, int, int, int, int, int, text, text, boolean) to anon, authenticated;
grant execute on function public.enroll_student(text, text, text, text, uuid, uuid) to anon, authenticated;
grant execute on function public.is_staff() to authenticated;

-- ---------------------------------------------------------------------
-- 9. Realtime (dashboard + timetable update live)
-- ---------------------------------------------------------------------
do $$
begin
  begin alter publication supabase_realtime add table public.students;           exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.payments;           exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.timetable_sessions; exception when duplicate_object then null; end;
end $$;

-- ---------------------------------------------------------------------
-- 10. After creating your first user (Authentication > Users > Add user),
--     make them an admin:
--
--   insert into public.staff (user_id, role)
--   select id, 'admin' from auth.users where email = 'you@your-school.ma';
-- ---------------------------------------------------------------------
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

-- ===== Migration 002 (teachers, settings, staff management) =====
-- =====================================================================
--  Migration 002 – Teachers, Center settings, Staff management
--  Run once in Supabase > SQL Editor (safe to run again).
-- =====================================================================

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.staff where user_id = auth.uid() and role = 'admin');
$$;
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;

-- ------------------------------ teachers ------------------------------
create table if not exists public.teachers (
  id         uuid primary key default gen_random_uuid(),
  full_name  text not null unique check (char_length(full_name) between 2 and 80),
  track      text check (track in ('German', 'French', 'English', 'Spanish', 'Web Dev')),
  phone      text check (phone is null or phone ~ '^\+?[0-9 ()-]{8,20}$'),
  email      text check (email is null or email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  active     boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.teachers enable row level security;
drop policy if exists "staff full access" on public.teachers;
create policy "staff full access" on public.teachers
  for all to authenticated using (public.is_staff()) with check (public.is_staff());
revoke all on public.teachers from anon;

-- teachers that already appear in your timetable become teacher records
insert into public.teachers (full_name, track)
select distinct on (teacher) teacher, track from public.timetable_sessions order by teacher, created_at
on conflict (full_name) do nothing;

-- renaming a teacher renames them in every class; deleting one with classes is refused
create or replace function public.teacher_rename_cascade()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.timetable_sessions set teacher = new.full_name where teacher = old.full_name;
  return new;
end;
$$;
drop trigger if exists teachers_rename on public.teachers;
create trigger teachers_rename after update of full_name on public.teachers
  for each row when (old.full_name is distinct from new.full_name)
  execute function public.teacher_rename_cascade();

create or replace function public.teacher_delete_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.timetable_sessions where teacher = old.full_name) then
    raise exception 'teacher_has_sessions';
  end if;
  return old;
end;
$$;
drop trigger if exists teachers_delete_guard on public.teachers;
create trigger teachers_delete_guard before delete on public.teachers
  for each row execute function public.teacher_delete_guard();

-- ------------------------------ center settings ------------------------------
create table if not exists public.center_settings (
  id         smallint primary key default 1 check (id = 1),
  name       text not null default 'Maamoura Language Centre' check (char_length(name) between 2 and 80),
  city       text not null default 'Marrakech campus' check (char_length(city) <= 80),
  phone      text check (char_length(phone) <= 30),
  email      text check (char_length(email) <= 120),
  address    text check (char_length(address) <= 200),
  updated_at timestamptz not null default now()
);
insert into public.center_settings (id) values (1) on conflict (id) do nothing;
alter table public.center_settings enable row level security;
drop policy if exists "staff read" on public.center_settings;
create policy "staff read" on public.center_settings for select to authenticated using (public.is_staff());
drop policy if exists "admin update" on public.center_settings;
create policy "admin update" on public.center_settings for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
revoke all on public.center_settings from anon;

-- name + city only, readable by anyone (login page, public placement test)
create or replace function public.get_center_profile()
returns table (name text, city text)
language sql stable security definer set search_path = public as $$
  select c.name, c.city from public.center_settings c where c.id = 1;
$$;
revoke all on function public.get_center_profile() from public;
grant execute on function public.get_center_profile() to anon, authenticated;

-- ------------------------------ staff management (admins only) ------------------------------
create or replace function public.list_staff()
returns table (user_id uuid, email text, role text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select s.user_id, u.email::text, s.role, s.created_at
  from public.staff s join auth.users u on u.id = s.user_id
  where public.is_admin()
  order by s.created_at;
$$;

create or replace function public.add_staff(p_email text, p_role text default 'staff')
returns void language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  if p_role not in ('admin', 'staff') then raise exception 'invalid_role'; end if;
  select id into v from auth.users where lower(email) = lower(btrim(p_email));
  if v is null then raise exception 'user_not_found'; end if;
  insert into public.staff (user_id, role) values (v, p_role)
  on conflict (user_id) do update set role = excluded.role;
end;
$$;

create or replace function public.remove_staff(p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  if p_user = auth.uid() then raise exception 'cannot_remove_self'; end if;
  delete from public.staff where user_id = p_user;
end;
$$;

revoke all on function public.list_staff() from public;
revoke all on function public.add_staff(text, text) from public;
revoke all on function public.remove_staff(uuid) from public;
grant execute on function public.list_staff() to authenticated;
grant execute on function public.add_staff(text, text) to authenticated;
grant execute on function public.remove_staff(uuid) to authenticated;

-- realtime
do $$
begin
  begin alter publication supabase_realtime add table public.teachers; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.center_settings; exception when duplicate_object then null; end;
end $$;

-- ===== Migration 003 (weekly exercises) =====
-- =====================================================================
--  Migration 003 – Weekly exercises (AI draft -> teacher approval -> WhatsApp)
--  Run once in Supabase > SQL Editor (safe to run again).
-- =====================================================================
create extension if not exists pgcrypto;

-- One exercise per course per week. A "course" = track + level + class title.
create table if not exists public.exercises (
  id            uuid primary key default gen_random_uuid(),
  week_start    date not null,                                   -- the Monday of the week
  course_title  text not null,
  track         text not null,
  level         text,
  title         text not null check (char_length(title) between 1 and 160),
  body          text not null default '' check (char_length(body) <= 12000),
  answer_key    text not null default '' check (char_length(answer_key) <= 12000),
  status        text not null default 'draft' check (status in ('draft', 'approved', 'sent')),
  generated_by  text not null default 'teacher' check (generated_by in ('ai', 'teacher')),
  approved_by   uuid references auth.users (id) on delete set null,
  approved_at   timestamptz,
  sent_at       timestamptz,
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create unique index if not exists exercises_course_week_idx
  on public.exercises (week_start, course_title, track, coalesce(level, ''));

create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end;
$$;
drop trigger if exists exercises_touch on public.exercises;
create trigger exercises_touch before update on public.exercises
  for each row execute function public.touch_updated_at();

-- One row per student per exercise: holds the private link token and the WhatsApp result.
create table if not exists public.exercise_deliveries (
  id            uuid primary key default gen_random_uuid(),
  exercise_id   uuid not null references public.exercises (id) on delete cascade,
  student_id    uuid not null references public.students (id) on delete cascade,
  token         text not null unique default encode(gen_random_bytes(18), 'hex'),   -- 36 hex chars, unguessable
  status        text not null default 'pending' check (status in ('pending', 'sent', 'failed')),
  attempts      smallint not null default 0,
  error         text,
  wa_message_id text,                                            -- 'manual' when a teacher sent it by hand
  sent_at       timestamptz,
  opened_at     timestamptz,
  created_at    timestamptz not null default now(),
  unique (exercise_id, student_id)
);
create index if not exists exercise_deliveries_exercise_idx on public.exercise_deliveries (exercise_id);

alter table public.exercises          enable row level security;
alter table public.exercise_deliveries enable row level security;
drop policy if exists "staff full access" on public.exercises;
create policy "staff full access" on public.exercises
  for all to authenticated using (public.is_staff()) with check (public.is_staff());
drop policy if exists "staff full access" on public.exercise_deliveries;
create policy "staff full access" on public.exercise_deliveries
  for all to authenticated using (public.is_staff()) with check (public.is_staff());
revoke all on public.exercises, public.exercise_deliveries from anon;

-- Public student page: needs the private token, never exposes the answer key or other students.
create or replace function public.get_exercise_by_token(p_token text)
returns table (title text, body text, course_title text, track text, level text, week_start date, student_name text)
language plpgsql
security definer
set search_path = public
as $$
declare v_ex uuid;
begin
  if p_token is null or char_length(p_token) <> 36 then return; end if;
  update public.exercise_deliveries d
     set opened_at = coalesce(d.opened_at, now())
    from public.exercises e
   where d.token = p_token and e.id = d.exercise_id and e.status in ('approved', 'sent')
  returning d.exercise_id into v_ex;
  if v_ex is null then return; end if;
  return query
    select e.title, e.body, e.course_title, e.track, e.level, e.week_start, split_part(s.full_name, ' ', 1)
      from public.exercise_deliveries d
      join public.exercises e on e.id = d.exercise_id
      join public.students  s on s.id = d.student_id
     where d.token = p_token;
end;
$$;
revoke all on function public.get_exercise_by_token(text) from public;
grant execute on function public.get_exercise_by_token(text) to anon, authenticated;

do $$
begin
  begin alter publication supabase_realtime add table public.exercises;           exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.exercise_deliveries; exception when duplicate_object then null; end;
end $$;

-- ====== Migration 004 (exercise submissions) ======

-- One submission per student link (delivery). The student may re-send until the teacher grades it.
create table if not exists public.exercise_submissions (
  delivery_id  uuid primary key references public.exercise_deliveries (id) on delete cascade,
  answers      jsonb not null default '[]'::jsonb check (jsonb_typeof(answers) = 'array'),
  submitted_at timestamptz not null default now(),
  score        numeric(4, 1) check (score is null or (score >= 0 and score <= 20)),
  feedback     text check (feedback is null or char_length(feedback) <= 2000),
  graded_at    timestamptz,
  graded_by    uuid references auth.users (id) on delete set null
);

alter table public.exercise_submissions enable row level security;
drop policy if exists "staff full access" on public.exercise_submissions;
create policy "staff full access" on public.exercise_submissions
  for all to authenticated using (public.is_staff()) with check (public.is_staff());
revoke all on public.exercise_submissions from anon;

-- Student page: same private token as before, now also returns the student's own submission.
drop function if exists public.get_exercise_by_token(text);
create or replace function public.get_exercise_by_token(p_token text)
returns table (title text, body text, course_title text, track text, level text, week_start date, student_name text, submission jsonb)
language plpgsql
security definer
set search_path = public
as $$
declare v_ex uuid;
begin
  if p_token is null or char_length(p_token) <> 36 then return; end if;
  update public.exercise_deliveries d
     set opened_at = coalesce(d.opened_at, now())
    from public.exercises e
   where d.token = p_token and e.id = d.exercise_id and e.status in ('approved', 'sent')
  returning d.exercise_id into v_ex;
  if v_ex is null then return; end if;
  return query
    select e.title, e.body, e.course_title, e.track, e.level, e.week_start, split_part(s.full_name, ' ', 1),
           (select jsonb_build_object('answers', x.answers, 'submitted_at', x.submitted_at, 'score', x.score,
                                      'feedback', x.feedback, 'graded_at', x.graded_at)
              from public.exercise_submissions x where x.delivery_id = d.id)
      from public.exercise_deliveries d
      join public.exercises e on e.id = d.exercise_id
      join public.students  s on s.id = d.student_id
     where d.token = p_token;
end;
$$;
revoke all on function public.get_exercise_by_token(text) from public;
grant execute on function public.get_exercise_by_token(text) to anon, authenticated;

-- Student sends (or re-sends) answers. Returns 'ok' | 'invalid' | 'graded' | 'notfound'.
create or replace function public.submit_exercise_by_token(p_token text, p_answers jsonb)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare v_id uuid; v_graded timestamptz; v_i int; v_any boolean := false;
begin
  if p_token is null or char_length(p_token) <> 36 then return 'notfound'; end if;
  select d.id into v_id
    from public.exercise_deliveries d join public.exercises e on e.id = d.exercise_id
   where d.token = p_token and e.status in ('approved', 'sent');
  if v_id is null then return 'notfound'; end if;

  if p_answers is null or jsonb_typeof(p_answers) <> 'array' or jsonb_array_length(p_answers) not between 1 and 40 then return 'invalid'; end if;
  for v_i in 0 .. jsonb_array_length(p_answers) - 1 loop
    if jsonb_typeof(p_answers -> v_i) <> 'string' or char_length(p_answers ->> v_i) > 3000 then return 'invalid'; end if;
    if btrim(p_answers ->> v_i) <> '' then v_any := true; end if;
  end loop;
  if not v_any then return 'invalid'; end if;

  select graded_at into v_graded from public.exercise_submissions where delivery_id = v_id;
  if v_graded is not null then return 'graded'; end if;

  insert into public.exercise_submissions (delivery_id, answers, submitted_at)
  values (v_id, p_answers, now())
  on conflict (delivery_id) do update set answers = excluded.answers, submitted_at = now();
  return 'ok';
end;
$$;
revoke all on function public.submit_exercise_by_token(text, jsonb) from public;
grant execute on function public.submit_exercise_by_token(text, jsonb) to anon, authenticated;

do $$
begin
  begin alter publication supabase_realtime add table public.exercise_submissions; exception when duplicate_object then null; end;
end $$;

-- ====== Migration 005 (teacher access + notifications) ======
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

-- ====== Migration 006 (centre logo) ======
alter table public.center_settings drop constraint if exists center_logo_ok;
alter table public.center_settings add constraint center_logo_ok
  check (logo is null or (logo like 'data:image/png;base64,%' or logo like 'data:image/webp;base64,%' or logo like 'data:image/jpeg;base64,%') and char_length(logo) <= 200000);

-- name + city + logo, readable by anyone (login page, public placement test)
drop function if exists public.get_center_profile();
create or replace function public.get_center_profile()
returns table (name text, city text, logo text)
language sql stable security definer set search_path = public as $$
  select c.name, c.city, c.logo from public.center_settings c where c.id = 1;
$$;
revoke all on function public.get_center_profile() from public;
grant execute on function public.get_center_profile() to anon, authenticated;
