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
alter table public.center_settings add column if not exists logo text;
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

-- ====== Migration 007 (attendance) ======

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

-- ====== Migration 008 (AI assistant) ======

create table if not exists public.ai_conversations (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null default auth.uid() references auth.users (id) on delete cascade,
  title      text not null default '' check (char_length(title) <= 120),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists ai_conversations_user_idx on public.ai_conversations (user_id, updated_at desc);

create table if not exists public.ai_messages (
  id              uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.ai_conversations (id) on delete cascade,
  role            text not null check (role in ('user', 'assistant')),
  content         text not null check (char_length(content) <= 12000),
  sources         jsonb not null default '[]'::jsonb,
  created_at      timestamptz not null default now()
);
create index if not exists ai_messages_conv_idx on public.ai_messages (conversation_id, created_at);

-- append-only record of every tool the assistant ran (who, what, with which arguments, how many rows)
create table if not exists public.ai_action_log (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null default auth.uid(),
  conversation_id uuid,
  tool            text not null,
  args            jsonb not null default '{}'::jsonb,
  ok              boolean not null,
  rows_returned   integer,
  error           text,
  created_at      timestamptz not null default now()
);
create index if not exists ai_action_log_time_idx on public.ai_action_log (created_at desc);

alter table public.ai_conversations enable row level security;
alter table public.ai_messages      enable row level security;
alter table public.ai_action_log    enable row level security;

drop policy if exists "own conversations" on public.ai_conversations;
create policy "own conversations" on public.ai_conversations for all to authenticated
  using (user_id = auth.uid() and (public.is_staff() or public.is_teacher()))
  with check (user_id = auth.uid() and (public.is_staff() or public.is_teacher()));

drop policy if exists "own messages" on public.ai_messages;
create policy "own messages" on public.ai_messages for all to authenticated
  using (exists (select 1 from public.ai_conversations c where c.id = conversation_id))
  with check (exists (select 1 from public.ai_conversations c where c.id = conversation_id));

drop policy if exists "log insert own" on public.ai_action_log;
create policy "log insert own" on public.ai_action_log for insert to authenticated
  with check (user_id = auth.uid() and (public.is_staff() or public.is_teacher()));
drop policy if exists "log read admin" on public.ai_action_log;
create policy "log read admin" on public.ai_action_log for select to authenticated using (public.is_admin());

revoke all on public.ai_conversations, public.ai_messages, public.ai_action_log from anon;
revoke update, delete on public.ai_action_log from authenticated;

-- attendance for the assistant: names included, scoped to the caller's classes (teachers cannot read students directly)
create or replace function public.attendance_export(p_from date, p_to date)
returns table (class_date date, session_id uuid, session_title text, student_id uuid, student_name text, status text, note text)
language sql stable security definer set search_path = public as $$
  select a.class_date, a.session_id, t.title, a.student_id, s.full_name, a.status, a.note
    from public.attendance_records a
    join public.timetable_sessions t on t.id = a.session_id
    join public.students s on s.id = a.student_id
   where a.class_date between p_from and p_to and public.can_manage_session(a.session_id)
   order by a.class_date desc, t.title, s.full_name
   limit 5000;
$$;
revoke all on function public.attendance_export(date, date) from public;
revoke execute on function public.attendance_export(date, date) from anon;
grant execute on function public.attendance_export(date, date) to authenticated;

-- ====== Migration 009 (lesson log + exams) ======

create table if not exists public.lesson_logs (
  id          uuid primary key default gen_random_uuid(),
  session_id  uuid not null references public.timetable_sessions (id) on delete cascade,
  lesson_date date not null,
  topic       text not null check (char_length(btrim(topic)) between 1 and 200),
  content     text check (content is null or char_length(content) <= 2000),
  homework    text check (homework is null or char_length(homework) <= 500),
  created_by  uuid default auth.uid() references auth.users (id) on delete set null,
  updated_at  timestamptz not null default now(),
  unique (session_id, lesson_date)
);
create index if not exists lesson_logs_session_idx on public.lesson_logs (session_id, lesson_date desc);

create or replace function public.check_lesson_row()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_day smallint;
begin
  select day into v_day from public.timetable_sessions where id = new.session_id;
  if v_day is null then raise exception 'class_not_found'; end if;
  if (extract(isodow from new.lesson_date)::int - 1) <> v_day then raise exception 'wrong_weekday'; end if;
  if new.lesson_date > (now() at time zone 'Africa/Casablanca')::date then raise exception 'future_date'; end if;
  new.topic := btrim(new.topic);
  new.created_by := coalesce(auth.uid(), new.created_by);
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists lesson_check on public.lesson_logs;
create trigger lesson_check before insert or update on public.lesson_logs
  for each row execute function public.check_lesson_row();

alter table public.lesson_logs enable row level security;
drop policy if exists "session access" on public.lesson_logs;
create policy "session access" on public.lesson_logs
  for all to authenticated using (public.can_manage_session(session_id)) with check (public.can_manage_session(session_id));
revoke all on public.lesson_logs from anon;

create table if not exists public.exams (
  id         uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.timetable_sessions (id) on delete cascade,
  title      text not null check (char_length(btrim(title)) between 1 and 120),
  kind       text not null default 'test' check (kind in ('quiz', 'test', 'midterm', 'final', 'oral', 'other')),
  exam_date  date not null,
  max_score  numeric(6, 2) not null default 20 check (max_score > 0 and max_score <= 1000),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists exams_session_idx on public.exams (session_id, exam_date desc);

create table if not exists public.exam_results (
  id         uuid primary key default gen_random_uuid(),
  exam_id    uuid not null references public.exams (id) on delete cascade,
  student_id uuid not null references public.students (id) on delete cascade,
  score      numeric(6, 2) check (score is null or score >= 0),
  absent     boolean not null default false,
  note       text check (note is null or char_length(note) <= 200),
  entered_by uuid default auth.uid() references auth.users (id) on delete set null,
  entered_at timestamptz not null default now(),
  unique (exam_id, student_id),
  check (not (absent and score is not null))
);
create index if not exists exam_results_student_idx on public.exam_results (student_id);

create or replace function public.can_manage_exam(p_exam uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.exams e where e.id = p_exam and public.can_manage_session(e.session_id));
$$;

create or replace function public.check_exam_result()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_max numeric; v_session uuid;
begin
  select max_score, session_id into v_max, v_session from public.exams where id = new.exam_id;
  if v_max is null then raise exception 'exam_not_found'; end if;
  if new.score is not null and new.score > v_max then raise exception 'score_too_high'; end if;
  if tg_op = 'INSERT' and not exists (select 1 from public.students where id = new.student_id and session_id = v_session) then
    raise exception 'student_not_in_class';
  end if;
  new.entered_by := auth.uid();
  new.entered_at := now();
  return new;
end;
$$;
drop trigger if exists exam_result_check on public.exam_results;
create trigger exam_result_check before insert or update on public.exam_results
  for each row execute function public.check_exam_result();

create or replace function public.check_exam_row()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.title := btrim(new.title);
  if tg_op = 'UPDATE' then
    if new.session_id <> old.session_id and exists (select 1 from public.exam_results where exam_id = new.id) then raise exception 'exam_has_results'; end if;
    if new.max_score < old.max_score and exists (select 1 from public.exam_results where exam_id = new.id and score > new.max_score) then raise exception 'score_too_high'; end if;
  end if;
  new.created_by := coalesce(auth.uid(), new.created_by);
  return new;
end;
$$;
drop trigger if exists exam_check on public.exams;
create trigger exam_check before insert or update on public.exams
  for each row execute function public.check_exam_row();

alter table public.exams enable row level security;
alter table public.exam_results enable row level security;
drop policy if exists "session access" on public.exams;
create policy "session access" on public.exams
  for all to authenticated using (public.can_manage_session(session_id)) with check (public.can_manage_session(session_id));
drop policy if exists "exam access" on public.exam_results;
create policy "exam access" on public.exam_results
  for all to authenticated using (public.can_manage_exam(exam_id)) with check (public.can_manage_exam(exam_id));
revoke all on public.exams, public.exam_results from anon;

create or replace function public.exam_roster(p_exam uuid)
returns table (student_id uuid, full_name text, score numeric, absent boolean, note text)
language sql stable security definer set search_path = public as $$
  select s.id, s.full_name, r.score, coalesce(r.absent, false), r.note
    from public.exams e
    join public.students s on s.session_id = e.session_id and s.status <> 'inactive'
    left join public.exam_results r on r.exam_id = e.id and r.student_id = s.id
   where e.id = p_exam and public.can_manage_session(e.session_id)
   order by s.full_name;
$$;

create or replace function public.save_exam_results(p_exam uuid, p_rows jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare r jsonb; v_score numeric; v_absent boolean; v_n integer := 0; v_raw text;
begin
  if not public.can_manage_exam(p_exam) then raise exception 'forbidden'; end if;
  if p_rows is null or jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) > 100 then raise exception 'invalid_rows'; end if;
  for r in select * from jsonb_array_elements(p_rows) loop
    v_raw := nullif(btrim(coalesce(r ->> 'score', '')), '');
    v_absent := coalesce((r ->> 'absent')::boolean, false);
    if v_raw is not null and v_raw !~ '^[0-9]+([.,][0-9]{1,2})?$' then raise exception 'invalid_score'; end if;
    v_score := case when v_raw is null or v_absent then null else replace(v_raw, ',', '.')::numeric end;
    if v_score is null and not v_absent then
      delete from public.exam_results where exam_id = p_exam and student_id = (r ->> 'student_id')::uuid;
    else
      insert into public.exam_results (exam_id, student_id, score, absent, note)
      values (p_exam, (r ->> 'student_id')::uuid, v_score, v_absent, nullif(left(btrim(coalesce(r ->> 'note', '')), 200), ''))
      on conflict (exam_id, student_id) do update set score = excluded.score, absent = excluded.absent, note = excluded.note;
      v_n := v_n + 1;
    end if;
  end loop;
  return v_n;
end;
$$;

create or replace function public.exam_overview(p_session uuid default null)
returns table (id uuid, session_id uuid, session_title text, title text, kind text, exam_date date, max_score numeric, entered integer, absent integer, average numeric)
language sql stable security definer set search_path = public as $$
  select e.id, e.session_id, t.title, e.title, e.kind, e.exam_date, e.max_score,
         count(r.id)::int, count(r.id) filter (where r.absent)::int, round(avg(r.score), 2)
    from public.exams e
    join public.timetable_sessions t on t.id = e.session_id
    left join public.exam_results r on r.exam_id = e.id
   where public.can_manage_session(e.session_id) and (p_session is null or e.session_id = p_session)
   group by e.id, t.title
   order by e.exam_date desc, e.created_at desc limit 200;
$$;

create or replace function public.exam_export(p_from date, p_to date)
returns table (exam_id uuid, exam_title text, kind text, exam_date date, max_score numeric, session_id uuid, session_title text,
               student_id uuid, student_name text, score numeric, absent boolean)
language sql stable security definer set search_path = public as $$
  select e.id, e.title, e.kind, e.exam_date, e.max_score, e.session_id, t.title, s.id, s.full_name, r.score, coalesce(r.absent, false)
    from public.exams e
    join public.timetable_sessions t on t.id = e.session_id
    join public.exam_results r on r.exam_id = e.id
    join public.students s on s.id = r.student_id
   where e.exam_date between p_from and p_to and public.can_manage_session(e.session_id)
   order by e.exam_date desc, t.title, s.full_name
   limit 5000;
$$;
create or replace function public.lesson_export(p_from date, p_to date)
returns table (lesson_date date, session_id uuid, session_title text, track text, level text, topic text, content text, homework text)
language sql stable security definer set search_path = public as $$
  select l.lesson_date, l.session_id, t.title, t.track, t.level, l.topic, l.content, l.homework
    from public.lesson_logs l join public.timetable_sessions t on t.id = l.session_id
   where l.lesson_date between p_from and p_to and public.can_manage_session(l.session_id)
   order by l.lesson_date desc, t.title
   limit 2000;
$$;

revoke all on function public.can_manage_exam(uuid), public.exam_roster(uuid), public.save_exam_results(uuid, jsonb), public.exam_overview(uuid),
  public.exam_export(date, date), public.lesson_export(date, date) from public;
revoke execute on function public.can_manage_exam(uuid), public.exam_roster(uuid), public.save_exam_results(uuid, jsonb), public.exam_overview(uuid),
  public.exam_export(date, date), public.lesson_export(date, date) from anon;
grant execute on function public.can_manage_exam(uuid), public.exam_roster(uuid), public.save_exam_results(uuid, jsonb), public.exam_overview(uuid),
  public.exam_export(date, date), public.lesson_export(date, date) to authenticated;

do $$
begin
  begin alter publication supabase_realtime add table public.lesson_logs; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.exams; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.exam_results; exception when duplicate_object then null; end;
end $$;

-- ====== Migration 010 (online classes) ======
alter table public.timetable_sessions add column if not exists mode text not null default 'in_person';
alter table public.timetable_sessions add column if not exists meeting_url text;
alter table public.timetable_sessions alter column room drop not null;

alter table public.timetable_sessions drop constraint if exists session_mode_valid;
alter table public.timetable_sessions add constraint session_mode_valid check (mode in ('in_person', 'online'));

alter table public.timetable_sessions drop constraint if exists session_mode_rules;
alter table public.timetable_sessions add constraint session_mode_rules check (
  (mode = 'in_person' and room is not null and meeting_url is null)
  or (mode = 'online' and room is null and (meeting_url is null or (meeting_url ~ '^https://[^[:space:]<>"]+$' and char_length(meeting_url) between 12 and 500)))
);
