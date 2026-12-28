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

-- ====== Migration 011 (real placement test) ======

alter table public.placement_results add column if not exists reading_score smallint check (reading_score between 0 and 100);
alter table public.placement_results add column if not exists session_id uuid;

create table if not exists public.placement_passages (
  id       serial primary key,
  language text not null check (language in ('en', 'fr', 'de', 'es')),
  level    smallint not null check (level between 0 and 4),
  body     text not null,
  unique (language, body)
);
create table if not exists public.placement_questions (
  id         serial primary key,
  language   text not null check (language in ('en', 'fr', 'de', 'es')),
  level      smallint not null check (level between 0 and 4),
  kind       text not null check (kind in ('g', 'v', 'r')),
  passage_id integer references public.placement_passages (id) on delete cascade,
  prompt     text not null,
  options    jsonb not null check (jsonb_typeof(options) = 'array' and jsonb_array_length(options) between 2 and 5),
  correct    smallint not null check (correct >= 0),
  unique (language, prompt)
);
create table if not exists public.placement_sessions (
  id               uuid primary key default gen_random_uuid(),
  language         text not null check (language in ('en', 'fr', 'de', 'es')),
  level            smallint not null default 1 check (level between 0 and 4),
  step             integer not null default 0,
  pending_question integer,
  status           text not null default 'active' check (status in ('active', 'mcq_done', 'finished')),
  started_at       timestamptz not null default now(),
  finished_at      timestamptz,
  result_id        uuid
);
create index if not exists placement_sessions_started_idx on public.placement_sessions (started_at);
create table if not exists public.placement_answers (
  session_id  uuid not null references public.placement_sessions (id) on delete cascade,
  question_id integer not null references public.placement_questions (id) on delete cascade,
  position    integer not null,
  level       smallint not null,
  kind        text not null,
  correct     boolean not null,
  primary key (session_id, question_id)
);

alter table public.placement_passages enable row level security;
alter table public.placement_questions enable row level security;
alter table public.placement_sessions enable row level security;
alter table public.placement_answers enable row level security;
revoke all on public.placement_passages, public.placement_questions, public.placement_sessions, public.placement_answers from anon, authenticated;


insert into public.placement_passages (language, level, body) values ('en', 0, $q$Tom is ten years old. He lives in a small house with his mother, his father and his dog, Max. Every morning Tom walks to school with his friend Ben. After school, he plays football in the garden.$q$) on conflict (language, body) do update set level = excluded.level;
insert into public.placement_passages (language, level, body) values ('en', 1, $q$Last weekend, Sara visited her grandmother in the countryside. The weather was sunny, so they had lunch outside and then picked apples from the old tree. Sara wanted to stay longer, but she had to take the six o’clock train because she had an exam on Monday.$q$) on conflict (language, body) do update set level = excluded.level;
insert into public.placement_passages (language, level, body) values ('en', 2, $q$Many people now work from home at least two days a week. This saves time and money on travel, and workers often say they are more productive. However, some employees feel lonely and miss talking to colleagues, so a lot of companies ask them to come to the office for important meetings.$q$) on conflict (language, body) do update set level = excluded.level;
insert into public.placement_passages (language, level, body) values ('en', 3, $q$The town council has announced plans to ban cars from the city centre at weekends. Supporters argue that the measure would reduce pollution and make the streets safer for pedestrians. Shop owners, on the other hand, fear that fewer customers will visit if they cannot drive there, and they are demanding a trial period before the ban becomes permanent.$q$) on conflict (language, body) do update set level = excluded.level;
insert into public.placement_passages (language, level, body) values ('en', 4, $q$Although the study found a correlation between sleep duration and academic performance, the authors caution against drawing causal conclusions. Students who sleep longer may simply have fewer commitments or more stable home environments, factors that independently influence results. The researchers therefore recommend controlled experiments before schools alter their timetables.$q$) on conflict (language, body) do update set level = excluded.level;
insert into public.placement_passages (language, level, body) values ('fr', 0, $q$Léa a huit ans. Elle habite à Rabat avec sa famille. Le samedi, elle va au marché avec sa mère. Elle aime acheter des fruits : des oranges et des fraises.$q$) on conflict (language, body) do update set level = excluded.level;
insert into public.placement_passages (language, level, body) values ('fr', 1, $q$Hier, Karim a raté son bus. Il a donc marché jusqu’à l’école et il est arrivé en retard. Son professeur n’était pas content, mais il a compris quand Karim a expliqué qu’il avait aidé une vieille dame à traverser la rue.$q$) on conflict (language, body) do update set level = excluded.level;
insert into public.placement_passages (language, level, body) values ('fr', 2, $q$De plus en plus de personnes font leurs courses sur Internet. C’est pratique, car on peut comparer les prix et recevoir les produits à la maison. Mais certains clients regrettent de ne pas pouvoir essayer les vêtements, et les retours sont parfois compliqués.$q$) on conflict (language, body) do update set level = excluded.level;
insert into public.placement_passages (language, level, body) values ('fr', 3, $q$La mairie souhaite créer davantage de pistes cyclables afin de réduire la circulation automobile. Les associations de cyclistes se félicitent de ce projet, tandis que certains commerçants craignent de perdre des places de stationnement, essentielles selon eux pour leur activité.$q$) on conflict (language, body) do update set level = excluded.level;
insert into public.placement_passages (language, level, body) values ('fr', 4, $q$Bien que les résultats de l’enquête semblent encourageants, les auteurs invitent à la prudence : l’échantillon est restreint et les participants ont été sélectionnés sur la base du volontariat, ce qui pourrait fausser les conclusions. Une étude plus large est donc jugée indispensable.$q$) on conflict (language, body) do update set level = excluded.level;
insert into public.placement_passages (language, level, body) values ('de', 0, $q$Anna wohnt in Berlin. Sie hat einen Bruder und eine Schwester. Am Wochenende besucht sie ihre Oma. Sie backen zusammen einen Kuchen.$q$) on conflict (language, body) do update set level = excluded.level;
insert into public.placement_passages (language, level, body) values ('de', 1, $q$Gestern war das Wetter schlecht, deshalb ist Murat zu Hause geblieben. Er hat ein Buch gelesen und seiner Freundin eine Nachricht geschrieben. Am Abend hat er für alle Spaghetti gekocht.$q$) on conflict (language, body) do update set level = excluded.level;
insert into public.placement_passages (language, level, body) values ('de', 2, $q$Immer mehr Menschen arbeiten zeitweise von zu Hause. Das spart Fahrzeit und viele fühlen sich konzentrierter. Manche vermissen jedoch den Kontakt zu den Kollegen, deshalb bitten viele Firmen ihre Mitarbeiter, zu wichtigen Besprechungen ins Büro zu kommen.$q$) on conflict (language, body) do update set level = excluded.level;
insert into public.placement_passages (language, level, body) values ('de', 3, $q$Die Stadt plant, im Zentrum an Wochenenden keine Autos mehr zuzulassen. Befürworter erhoffen sich weniger Lärm und sauberere Luft. Einzelhändler befürchten dagegen sinkende Umsätze und fordern, die Maßnahme zunächst in einer Testphase auszuprobieren.$q$) on conflict (language, body) do update set level = excluded.level;
insert into public.placement_passages (language, level, body) values ('de', 4, $q$Obwohl die Studie einen Zusammenhang zwischen Schlafdauer und Schulnoten festgestellt hat, warnen die Autoren vor voreiligen Schlüssen. Schüler, die länger schlafen, haben möglicherweise auch ein stabileres Umfeld, das ihre Leistungen unabhängig vom Schlaf beeinflusst. Vor einer Änderung der Unterrichtszeiten seien kontrollierte Experimente nötig.$q$) on conflict (language, body) do update set level = excluded.level;
insert into public.placement_passages (language, level, body) values ('es', 0, $q$Pablo tiene diez años. Vive en Madrid con sus padres y su gato. Cada mañana va al colegio con su hermana. Por la tarde juega al fútbol en el parque.$q$) on conflict (language, body) do update set level = excluded.level;
insert into public.placement_passages (language, level, body) values ('es', 1, $q$El sábado pasado, Lucía visitó a su abuela en el campo. Hacía buen tiempo, así que comieron en el jardín y después recogieron manzanas. Lucía quería quedarse más tiempo, pero tuvo que volver en tren porque tenía un examen el lunes.$q$) on conflict (language, body) do update set level = excluded.level;
insert into public.placement_passages (language, level, body) values ('es', 2, $q$Cada vez más personas trabajan desde casa algunos días a la semana. Ahorran tiempo en los desplazamientos y muchos dicen que se concentran mejor. Sin embargo, algunos echan de menos el contacto con sus compañeros, por eso varias empresas piden que acudan a la oficina para las reuniones importantes.$q$) on conflict (language, body) do update set level = excluded.level;
insert into public.placement_passages (language, level, body) values ('es', 3, $q$El ayuntamiento quiere prohibir el tráfico de coches en el centro los fines de semana. Quienes apoyan la medida creen que reducirá la contaminación y hará las calles más seguras. Los comerciantes, en cambio, temen perder clientes y piden una fase de prueba antes de aprobar la prohibición definitiva.$q$) on conflict (language, body) do update set level = excluded.level;
insert into public.placement_passages (language, level, body) values ('es', 4, $q$Aunque el estudio halló una relación entre las horas de sueño y el rendimiento escolar, los autores advierten contra sacar conclusiones precipitadas. Los alumnos que duermen más pueden tener, por ejemplo, un entorno familiar más estable, un factor que influye en las notas por sí mismo. Antes de modificar los horarios escolares, recomiendan realizar experimentos controlados.$q$) on conflict (language, body) do update set level = excluded.level;

insert into public.placement_questions (language, level, kind, prompt, options, correct) values
  ('en', 0, 'g', $q$My brother ___ in a bank.$q$, $q$["work", "works", "working"]$q$::jsonb, 1),
  ('en', 0, 'v', $q$I drink ___ in the morning.$q$, $q$["a chair", "coffee", "a window"]$q$::jsonb, 1),
  ('en', 0, 'g', $q$She ___ a student.$q$, $q$["is", "are", "am"]$q$::jsonb, 0),
  ('en', 0, 'g', $q$They ___ from Morocco.$q$, $q$["is", "are", "am"]$q$::jsonb, 1),
  ('en', 0, 'v', $q$A ___ has four legs and you sit on it.$q$, $q$["chair", "window", "pen"]$q$::jsonb, 0),
  ('en', 0, 'v', $q$Monday, Tuesday and Wednesday are days of the ___.$q$, $q$["week", "year", "colour"]$q$::jsonb, 0),
  ('en', 1, 'g', $q$We ___ to the cinema yesterday.$q$, $q$["go", "goes", "went"]$q$::jsonb, 2),
  ('en', 1, 'v', $q$A person who cooks in a restaurant is a ___.$q$, $q$["chef", "pilot", "dentist"]$q$::jsonb, 0),
  ('en', 1, 'g', $q$I ___ TV when you called.$q$, $q$["watched", "was watching", "watch"]$q$::jsonb, 1),
  ('en', 1, 'g', $q$There ___ any milk in the fridge.$q$, $q$["isn’t", "aren’t", "don’t"]$q$::jsonb, 0),
  ('en', 1, 'v', $q$I need to ___ the bus to get to work.$q$, $q$["take", "make", "do"]$q$::jsonb, 0),
  ('en', 1, 'v', $q$My sister’s husband is my ___.$q$, $q$["brother-in-law", "uncle", "cousin"]$q$::jsonb, 0),
  ('en', 2, 'g', $q$If it rains tomorrow, I ___ at home.$q$, $q$["stay", "will stay", "would stayed"]$q$::jsonb, 1),
  ('en', 2, 'v', $q$The meeting was ___ because the manager was ill.$q$, $q$["postponed", "prevented", "promised"]$q$::jsonb, 0),
  ('en', 2, 'g', $q$I have lived here ___ 2019.$q$, $q$["for", "since", "from"]$q$::jsonb, 1),
  ('en', 2, 'g', $q$You ___ park here. It is forbidden.$q$, $q$["mustn’t", "don’t have to", "needn’t to"]$q$::jsonb, 0),
  ('en', 2, 'v', $q$Could you ___ me a favour?$q$, $q$["do", "make", "take"]$q$::jsonb, 0),
  ('en', 2, 'v', $q$The flight was ___ because of the fog.$q$, $q$["cancelled", "closed", "finished"]$q$::jsonb, 0),
  ('en', 3, 'g', $q$She wishes she ___ more time last year.$q$, $q$["has", "had had", "would have"]$q$::jsonb, 1),
  ('en', 3, 'v', $q$His argument was so ___ that nobody could disagree.$q$, $q$["compelling", "compulsory", "compatible"]$q$::jsonb, 0),
  ('en', 3, 'g', $q$By the time we arrived, the film ___.$q$, $q$["already started", "had already started", "has already started"]$q$::jsonb, 1),
  ('en', 3, 'g', $q$I’d rather you ___ me the truth.$q$, $q$["told", "tell", "will tell"]$q$::jsonb, 0),
  ('en', 3, 'v', $q$She decided to ___ her job and travel the world.$q$, $q$["give up", "give in", "give out"]$q$::jsonb, 0),
  ('en', 3, 'v', $q$The company is trying to ___ costs.$q$, $q$["reduce", "reproduce", "reserve"]$q$::jsonb, 0),
  ('en', 4, 'g', $q$Had I known, I ___ differently.$q$, $q$["would act", "will have acted", "would have acted"]$q$::jsonb, 2),
  ('en', 4, 'v', $q$The new policy had a ___ effect on small businesses.$q$, $q$["detrimental", "detective", "decorative"]$q$::jsonb, 0),
  ('en', 4, 'g', $q$Not only ___ late, but he also forgot the documents.$q$, $q$["he was", "was he", "he is"]$q$::jsonb, 1),
  ('en', 4, 'g', $q$Were she to apply, she ___ a good chance.$q$, $q$["would have", "will have", "has"]$q$::jsonb, 0),
  ('en', 4, 'v', $q$The politician’s remarks were deliberately ___, leaving room for several interpretations.$q$, $q$["ambiguous", "ambitious", "abundant"]$q$::jsonb, 0),
  ('en', 4, 'v', $q$It is ___ to expect immediate results from such a reform.$q$, $q$["unrealistic", "unwilling", "unnatural"]$q$::jsonb, 0),
  ('fr', 0, 'g', $q$Je ___ étudiant.$q$, $q$["suis", "es", "sommes"]$q$::jsonb, 0),
  ('fr', 0, 'v', $q$Je bois du ___ le matin.$q$, $q$["café", "table", "livre"]$q$::jsonb, 0),
  ('fr', 0, 'g', $q$Elle ___ une pomme.$q$, $q$["mange", "manges", "mangent"]$q$::jsonb, 0),
  ('fr', 0, 'g', $q$Nous ___ français.$q$, $q$["parlons", "parlez", "parlent"]$q$::jsonb, 0),
  ('fr', 0, 'v', $q$On utilise un ___ pour écrire.$q$, $q$["stylo", "fauteuil", "nuage"]$q$::jsonb, 0),
  ('fr', 0, 'v', $q$Le contraire de « grand » est « ___ ».$q$, $q$["petit", "long", "froid"]$q$::jsonb, 0),
  ('fr', 1, 'g', $q$Hier, nous ___ au cinéma.$q$, $q$["allons", "sommes allés", "irons"]$q$::jsonb, 1),
  ('fr', 1, 'v', $q$Quelqu’un qui prépare le pain est un ___.$q$, $q$["boulanger", "médecin", "pilote"]$q$::jsonb, 0),
  ('fr', 1, 'g', $q$Hier, j’___ un film.$q$, $q$["ai vu", "vois", "verrai"]$q$::jsonb, 0),
  ('fr', 1, 'g', $q$Il y a ___ eau dans la bouteille.$q$, $q$["de l’", "du", "des"]$q$::jsonb, 0),
  ('fr', 1, 'v', $q$Pour acheter du pain, je vais à la ___.$q$, $q$["boulangerie", "pharmacie", "bibliothèque"]$q$::jsonb, 0),
  ('fr', 1, 'v', $q$Il fait très froid : je mets mon ___.$q$, $q$["manteau", "maillot", "sandale"]$q$::jsonb, 0),
  ('fr', 2, 'g', $q$Si j’avais le temps, je ___ voyager.$q$, $q$["pourrais", "peux", "pourrai"]$q$::jsonb, 0),
  ('fr', 2, 'v', $q$Je voudrais ___ un rendez-vous avec le directeur.$q$, $q$["prendre", "porter", "passer"]$q$::jsonb, 0),
  ('fr', 2, 'g', $q$Je pense que tu ___ raison.$q$, $q$["as", "aies", "aurais"]$q$::jsonb, 0),
  ('fr', 2, 'g', $q$Quand j’étais enfant, nous ___ toujours chez ma grand-mère le dimanche.$q$, $q$["allions", "sommes allés", "irons"]$q$::jsonb, 0),
  ('fr', 2, 'v', $q$Pouvez-vous me ___ le chemin de la gare ?$q$, $q$["indiquer", "inviter", "imaginer"]$q$::jsonb, 0),
  ('fr', 2, 'v', $q$Il a perdu son travail : il est au ___.$q$, $q$["chômage", "voyage", "courage"]$q$::jsonb, 0),
  ('fr', 3, 'g', $q$Il faut que tu ___ ton travail avant ce soir.$q$, $q$["finis", "finisses", "finiras"]$q$::jsonb, 1),
  ('fr', 3, 'v', $q$Cette décision a eu des ___ importantes sur l’économie.$q$, $q$["conséquences", "coïncidences", "connaissances"]$q$::jsonb, 0),
  ('fr', 3, 'g', $q$Les fleurs que j’ai ___ sont magnifiques.$q$, $q$["acheté", "achetées", "achetés"]$q$::jsonb, 1),
  ('fr', 3, 'g', $q$Je doute qu’il ___ la vérité.$q$, $q$["dit", "dise", "dira"]$q$::jsonb, 1),
  ('fr', 3, 'v', $q$Le gouvernement a décidé de ___ une nouvelle loi.$q$, $q$["voter", "voler", "vouer"]$q$::jsonb, 0),
  ('fr', 3, 'v', $q$Elle a eu une ___ idée : partir plus tôt.$q$, $q$["brillante", "brillamment", "brûlante"]$q$::jsonb, 0),
  ('fr', 4, 'g', $q$Bien qu’il ___ fatigué, il a continué à travailler.$q$, $q$["est", "soit", "serait"]$q$::jsonb, 1),
  ('fr', 4, 'v', $q$Son discours était si ___ qu’il a convaincu tout le monde.$q$, $q$["éloquent", "éphémère", "éloigné"]$q$::jsonb, 0),
  ('fr', 4, 'g', $q$Si j’avais su, je ne ___ pas venu.$q$, $q$["serais", "suis", "étais"]$q$::jsonb, 0),
  ('fr', 4, 'g', $q$Quoi qu’il ___, nous maintiendrons notre décision.$q$, $q$["arrive", "arrivera", "arrivait"]$q$::jsonb, 0),
  ('fr', 4, 'v', $q$Ses propos ont suscité une vive ___ dans l’opinion publique.$q$, $q$["polémique", "pelouse", "politesse"]$q$::jsonb, 0),
  ('fr', 4, 'v', $q$Il a ___ toutes les objections avec habileté.$q$, $q$["réfuté", "réfléchi", "réfugié"]$q$::jsonb, 0),
  ('de', 0, 'g', $q$Ich ___ Anna.$q$, $q$["bin", "heißt", "heiße"]$q$::jsonb, 2),
  ('de', 0, 'v', $q$Am Morgen trinke ich ___.$q$, $q$["Kaffee", "Tisch", "Fenster"]$q$::jsonb, 0),
  ('de', 0, 'g', $q$Er ___ Lehrer.$q$, $q$["ist", "bist", "sind"]$q$::jsonb, 0),
  ('de', 0, 'g', $q$Wir ___ aus Marokko.$q$, $q$["kommen", "kommt", "komme"]$q$::jsonb, 0),
  ('de', 0, 'v', $q$Mit einem ___ schreibt man.$q$, $q$["Stift", "Stuhl", "Schuh"]$q$::jsonb, 0),
  ('de', 0, 'v', $q$Der Montag ist ein Tag der ___.$q$, $q$["Woche", "Farbe", "Straße"]$q$::jsonb, 0),
  ('de', 1, 'g', $q$Gestern ___ wir ins Kino gegangen.$q$, $q$["sind", "haben", "werden"]$q$::jsonb, 0),
  ('de', 1, 'v', $q$Wer im Restaurant kocht, ist ein ___.$q$, $q$["Koch", "Pilot", "Lehrer"]$q$::jsonb, 0),
  ('de', 1, 'g', $q$Ich ___ gestern keine Zeit.$q$, $q$["hatte", "habe", "haben"]$q$::jsonb, 0),
  ('de', 1, 'g', $q$Ich gehe ___ Schule.$q$, $q$["in die", "in der", "in dem"]$q$::jsonb, 0),
  ('de', 1, 'v', $q$Ich muss einen ___ beim Arzt machen.$q$, $q$["Termin", "Wetter", "Beruf"]$q$::jsonb, 0),
  ('de', 1, 'v', $q$Im Winter ist es sehr ___.$q$, $q$["kalt", "laut", "schnell"]$q$::jsonb, 0),
  ('de', 2, 'g', $q$Ich möchte wissen, ___ er kommt.$q$, $q$["ob", "dass", "wenn"]$q$::jsonb, 0),
  ('de', 2, 'v', $q$Das Meeting wurde auf nächste Woche ___.$q$, $q$["verschoben", "verloren", "verboten"]$q$::jsonb, 0),
  ('de', 2, 'g', $q$Er hat vergessen, die Tür ___ schließen.$q$, $q$["zu", "an", "auf"]$q$::jsonb, 0),
  ('de', 2, 'g', $q$Wir treffen uns, ___ der Film beginnt.$q$, $q$["bevor", "obwohl", "deshalb"]$q$::jsonb, 0),
  ('de', 2, 'v', $q$Kannst du mir bitte ___, wie ich zum Bahnhof komme?$q$, $q$["erklären", "erzählen", "erleben"]$q$::jsonb, 0),
  ('de', 2, 'v', $q$Ich möchte ein Zimmer im Hotel ___.$q$, $q$["reservieren", "rasieren", "reparieren"]$q$::jsonb, 0),
  ('de', 3, 'g', $q$Wenn ich mehr Zeit ___, würde ich Deutsch lernen.$q$, $q$["habe", "hätte", "hatte"]$q$::jsonb, 1),
  ('de', 3, 'v', $q$Er hat sich bei der Firma um eine Stelle ___.$q$, $q$["beworben", "bestellt", "besucht"]$q$::jsonb, 0),
  ('de', 3, 'g', $q$Der Mann, ___ ich gestern geholfen habe, hat mir gedankt.$q$, $q$["dem", "den", "der"]$q$::jsonb, 0),
  ('de', 3, 'g', $q$Sie tut so, als ___ sie nichts wüsste.$q$, $q$["ob", "wenn", "dass"]$q$::jsonb, 0),
  ('de', 3, 'v', $q$Die Firma will ihre Produkte ins Ausland ___.$q$, $q$["exportieren", "explodieren", "exkursieren"]$q$::jsonb, 0),
  ('de', 3, 'v', $q$Sie hat die Prüfung mit Bravour ___.$q$, $q$["bestanden", "bestellt", "bestraft"]$q$::jsonb, 0),
  ('de', 4, 'g', $q$Das Buch, ___ Autor ich kenne, ist sehr bekannt.$q$, $q$["dessen", "deren", "dem"]$q$::jsonb, 0),
  ('de', 4, 'v', $q$Die Regierung will die Inflation ___.$q$, $q$["eindämmen", "einladen", "einkaufen"]$q$::jsonb, 0),
  ('de', 4, 'g', $q$Hätte ich das gewusst, ___ ich nicht gekommen.$q$, $q$["wäre", "war", "würde"]$q$::jsonb, 0),
  ('de', 4, 'g', $q$Die Besprechung, ___ Ergebnis noch offen ist, wird verschoben.$q$, $q$["dessen", "deren", "denen"]$q$::jsonb, 1),
  ('de', 4, 'v', $q$Der Politiker wurde wegen Korruption zum ___ aufgefordert.$q$, $q$["Rücktritt", "Rückgang", "Rückblick"]$q$::jsonb, 0),
  ('de', 4, 'v', $q$Die Verhandlungen sind in eine ___ geraten.$q$, $q$["Sackgasse", "Sammlung", "Sehnsucht"]$q$::jsonb, 0),
  ('es', 0, 'g', $q$Yo ___ estudiante.$q$, $q$["soy", "eres", "es"]$q$::jsonb, 0),
  ('es', 0, 'v', $q$Por la mañana bebo ___.$q$, $q$["café", "mesa", "ventana"]$q$::jsonb, 0),
  ('es', 0, 'g', $q$Ella ___ profesora.$q$, $q$["es", "eres", "soy"]$q$::jsonb, 0),
  ('es', 0, 'g', $q$Nosotros ___ en Marruecos.$q$, $q$["vivimos", "vivo", "viven"]$q$::jsonb, 0),
  ('es', 0, 'v', $q$Escribo con un ___.$q$, $q$["bolígrafo", "plato", "zapato"]$q$::jsonb, 0),
  ('es', 0, 'v', $q$El lunes es un día de la ___.$q$, $q$["semana", "camisa", "calle"]$q$::jsonb, 0),
  ('es', 1, 'g', $q$Ayer nosotros ___ al cine.$q$, $q$["vamos", "fuimos", "iremos"]$q$::jsonb, 1),
  ('es', 1, 'v', $q$La persona que cocina en un restaurante es el ___.$q$, $q$["cocinero", "piloto", "dentista"]$q$::jsonb, 0),
  ('es', 1, 'g', $q$Ayer yo ___ la cena.$q$, $q$["preparé", "preparo", "prepararé"]$q$::jsonb, 0),
  ('es', 1, 'g', $q$Me ___ el chocolate.$q$, $q$["gusta", "gustan", "gusto"]$q$::jsonb, 0),
  ('es', 1, 'v', $q$Para comprar pan voy a la ___.$q$, $q$["panadería", "farmacia", "biblioteca"]$q$::jsonb, 0),
  ('es', 1, 'v', $q$En invierno hace mucho ___.$q$, $q$["frío", "rápido", "alto"]$q$::jsonb, 0),
  ('es', 2, 'g', $q$Si tengo tiempo mañana, te ___.$q$, $q$["llamaré", "llamaría", "llamé"]$q$::jsonb, 0),
  ('es', 2, 'v', $q$La reunión fue ___ porque el jefe estaba enfermo.$q$, $q$["aplazada", "aplaudida", "apagada"]$q$::jsonb, 0),
  ('es', 2, 'g', $q$Cuando era niño, ___ al parque todos los días.$q$, $q$["iba", "fui", "voy"]$q$::jsonb, 0),
  ('es', 2, 'g', $q$Llevo dos años ___ español.$q$, $q$["estudiando", "estudio", "estudié"]$q$::jsonb, 0),
  ('es', 2, 'v', $q$¿Me puedes ___ cómo llegar a la estación?$q$, $q$["explicar", "explotar", "expulsar"]$q$::jsonb, 0),
  ('es', 2, 'v', $q$Quiero ___ una habitación en el hotel.$q$, $q$["reservar", "reparar", "resolver"]$q$::jsonb, 0),
  ('es', 3, 'g', $q$Espero que ___ buen tiempo el fin de semana.$q$, $q$["hace", "haga", "hará"]$q$::jsonb, 1),
  ('es', 3, 'v', $q$Tiene muchas ganas de ___ su propio negocio.$q$, $q$["emprender", "empeorar", "empatar"]$q$::jsonb, 0),
  ('es', 3, 'g', $q$Si hubiera estudiado más, ___ aprobado.$q$, $q$["habría", "había", "hube"]$q$::jsonb, 0),
  ('es', 3, 'g', $q$Es importante que ___ la verdad.$q$, $q$["digas", "dices", "dirás"]$q$::jsonb, 0),
  ('es', 3, 'v', $q$La empresa quiere ___ costes este año.$q$, $q$["reducir", "producir", "traducir"]$q$::jsonb, 0),
  ('es', 3, 'v', $q$Tuvimos que ___ la reunión por la tormenta.$q$, $q$["suspender", "suponer", "suspirar"]$q$::jsonb, 0),
  ('es', 4, 'g', $q$De haberlo sabido, ___ de otra manera.$q$, $q$["habría actuado", "actuaré", "actúo"]$q$::jsonb, 0),
  ('es', 4, 'v', $q$La nueva ley tuvo un efecto ___ en las pequeñas empresas.$q$, $q$["perjudicial", "perjudicado", "perfecto"]$q$::jsonb, 0),
  ('es', 4, 'g', $q$No creo que ___ llegado todavía.$q$, $q$["hayan", "han", "habrán"]$q$::jsonb, 0),
  ('es', 4, 'g', $q$Aunque ___ mucho dinero, no sería feliz.$q$, $q$["tuviera", "tengo", "tendré"]$q$::jsonb, 0),
  ('es', 4, 'v', $q$El ministro dio una respuesta deliberadamente ___, que admitía varias interpretaciones.$q$, $q$["ambigua", "ambiciosa", "abundante"]$q$::jsonb, 0),
  ('es', 4, 'v', $q$Las negociaciones llegaron a un ___ sin salida.$q$, $q$["callejón", "camino", "jardín"]$q$::jsonb, 0)
on conflict (language, prompt) do update set level = excluded.level, kind = excluded.kind, options = excluded.options, correct = excluded.correct, passage_id = null;

insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'en', 0, 'r', p.id, $q$Who does Tom walk to school with?$q$, $q$["His dog", "His friend Ben", "His mother"]$q$::jsonb, 1 from public.placement_passages p where p.language = 'en' and p.body = $q$Tom is ten years old. He lives in a small house with his mother, his father and his dog, Max. Every morning Tom walks to school with his friend Ben. After school, he plays football in the garden.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'en', 0, 'r', p.id, $q$Where does Tom play football?$q$, $q$["At school", "In the garden", "In the park"]$q$::jsonb, 1 from public.placement_passages p where p.language = 'en' and p.body = $q$Tom is ten years old. He lives in a small house with his mother, his father and his dog, Max. Every morning Tom walks to school with his friend Ben. After school, he plays football in the garden.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'en', 1, 'r', p.id, $q$Why did Sara leave at six?$q$, $q$["She was tired", "She had an exam on Monday", "The weather changed"]$q$::jsonb, 1 from public.placement_passages p where p.language = 'en' and p.body = $q$Last weekend, Sara visited her grandmother in the countryside. The weather was sunny, so they had lunch outside and then picked apples from the old tree. Sara wanted to stay longer, but she had to take the six o’clock train because she had an exam on Monday.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'en', 1, 'r', p.id, $q$What did they do after lunch?$q$, $q$["They took a train", "They picked apples", "They visited neighbours"]$q$::jsonb, 1 from public.placement_passages p where p.language = 'en' and p.body = $q$Last weekend, Sara visited her grandmother in the countryside. The weather was sunny, so they had lunch outside and then picked apples from the old tree. Sara wanted to stay longer, but she had to take the six o’clock train because she had an exam on Monday.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'en', 2, 'r', p.id, $q$Which disadvantage is mentioned?$q$, $q$["It costs more money", "Some people feel lonely", "Meetings are longer"]$q$::jsonb, 1 from public.placement_passages p where p.language = 'en' and p.body = $q$Many people now work from home at least two days a week. This saves time and money on travel, and workers often say they are more productive. However, some employees feel lonely and miss talking to colleagues, so a lot of companies ask them to come to the office for important meetings.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'en', 2, 'r', p.id, $q$Why do companies sometimes ask workers to come in?$q$, $q$["For important meetings", "To save money on travel", "Because homes are too noisy"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'en' and p.body = $q$Many people now work from home at least two days a week. This saves time and money on travel, and workers often say they are more productive. However, some employees feel lonely and miss talking to colleagues, so a lot of companies ask them to come to the office for important meetings.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'en', 3, 'r', p.id, $q$What do the shop owners ask for?$q$, $q$["A permanent ban", "A trial period", "Cheaper parking"]$q$::jsonb, 1 from public.placement_passages p where p.language = 'en' and p.body = $q$The town council has announced plans to ban cars from the city centre at weekends. Supporters argue that the measure would reduce pollution and make the streets safer for pedestrians. Shop owners, on the other hand, fear that fewer customers will visit if they cannot drive there, and they are demanding a trial period before the ban becomes permanent.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'en', 3, 'r', p.id, $q$Which argument in favour of the ban is mentioned?$q$, $q$["It would bring more customers", "It would reduce pollution", "It would make driving faster"]$q$::jsonb, 1 from public.placement_passages p where p.language = 'en' and p.body = $q$The town council has announced plans to ban cars from the city centre at weekends. Supporters argue that the measure would reduce pollution and make the streets safer for pedestrians. Shop owners, on the other hand, fear that fewer customers will visit if they cannot drive there, and they are demanding a trial period before the ban becomes permanent.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'en', 4, 'r', p.id, $q$What do the authors warn against?$q$, $q$["Assuming that sleep alone causes better grades", "Studying late at night", "Collecting data from students"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'en' and p.body = $q$Although the study found a correlation between sleep duration and academic performance, the authors caution against drawing causal conclusions. Students who sleep longer may simply have fewer commitments or more stable home environments, factors that independently influence results. The researchers therefore recommend controlled experiments before schools alter their timetables.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'en', 4, 'r', p.id, $q$What do the researchers suggest before timetables are changed?$q$, $q$["Controlled experiments", "Longer school days", "More homework"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'en' and p.body = $q$Although the study found a correlation between sleep duration and academic performance, the authors caution against drawing causal conclusions. Students who sleep longer may simply have fewer commitments or more stable home environments, factors that independently influence results. The researchers therefore recommend controlled experiments before schools alter their timetables.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'fr', 0, 'r', p.id, $q$Avec qui Léa va-t-elle au marché ?$q$, $q$["Avec sa mère", "Avec son père", "Avec son frère"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'fr' and p.body = $q$Léa a huit ans. Elle habite à Rabat avec sa famille. Le samedi, elle va au marché avec sa mère. Elle aime acheter des fruits : des oranges et des fraises.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'fr', 0, 'r', p.id, $q$Quand va-t-elle au marché ?$q$, $q$["Le samedi", "Le dimanche", "Le lundi"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'fr' and p.body = $q$Léa a huit ans. Elle habite à Rabat avec sa famille. Le samedi, elle va au marché avec sa mère. Elle aime acheter des fruits : des oranges et des fraises.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'fr', 1, 'r', p.id, $q$Comment Karim est-il allé à l’école ?$q$, $q$["À pied", "En voiture", "En train"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'fr' and p.body = $q$Hier, Karim a raté son bus. Il a donc marché jusqu’à l’école et il est arrivé en retard. Son professeur n’était pas content, mais il a compris quand Karim a expliqué qu’il avait aidé une vieille dame à traverser la rue.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'fr', 1, 'r', p.id, $q$Pourquoi le professeur a-t-il compris ?$q$, $q$["Karim avait aidé une dame", "Karim a menti", "Karim était fatigué"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'fr' and p.body = $q$Hier, Karim a raté son bus. Il a donc marché jusqu’à l’école et il est arrivé en retard. Son professeur n’était pas content, mais il a compris quand Karim a expliqué qu’il avait aidé une vieille dame à traverser la rue.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'fr', 2, 'r', p.id, $q$Quel avantage est mentionné ?$q$, $q$["Comparer les prix", "Essayer les vêtements", "Payer moins de taxes"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'fr' and p.body = $q$De plus en plus de personnes font leurs courses sur Internet. C’est pratique, car on peut comparer les prix et recevoir les produits à la maison. Mais certains clients regrettent de ne pas pouvoir essayer les vêtements, et les retours sont parfois compliqués.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'fr', 2, 'r', p.id, $q$Quel est un inconvénient ?$q$, $q$["Les livraisons sont gratuites", "On ne peut pas essayer les vêtements", "Il n’y a pas de choix"]$q$::jsonb, 1 from public.placement_passages p where p.language = 'fr' and p.body = $q$De plus en plus de personnes font leurs courses sur Internet. C’est pratique, car on peut comparer les prix et recevoir les produits à la maison. Mais certains clients regrettent de ne pas pouvoir essayer les vêtements, et les retours sont parfois compliqués.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'fr', 3, 'r', p.id, $q$Quelle est la crainte des commerçants ?$q$, $q$["Perdre des places de stationnement", "Voir moins de cyclistes", "Payer plus d’impôts"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'fr' and p.body = $q$La mairie souhaite créer davantage de pistes cyclables afin de réduire la circulation automobile. Les associations de cyclistes se félicitent de ce projet, tandis que certains commerçants craignent de perdre des places de stationnement, essentielles selon eux pour leur activité.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'fr', 3, 'r', p.id, $q$Quel est l’objectif de la mairie ?$q$, $q$["Réduire la circulation automobile", "Augmenter les prix", "Construire des parkings"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'fr' and p.body = $q$La mairie souhaite créer davantage de pistes cyclables afin de réduire la circulation automobile. Les associations de cyclistes se félicitent de ce projet, tandis que certains commerçants craignent de perdre des places de stationnement, essentielles selon eux pour leur activité.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'fr', 4, 'r', p.id, $q$Pourquoi les auteurs appellent-ils à la prudence ?$q$, $q$["L’échantillon est petit et non représentatif", "Les résultats sont négatifs", "L’enquête est trop ancienne"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'fr' and p.body = $q$Bien que les résultats de l’enquête semblent encourageants, les auteurs invitent à la prudence : l’échantillon est restreint et les participants ont été sélectionnés sur la base du volontariat, ce qui pourrait fausser les conclusions. Une étude plus large est donc jugée indispensable.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'fr', 4, 'r', p.id, $q$Que jugent-ils indispensable ?$q$, $q$["Une étude plus large", "L’arrêt de l’enquête", "Un nouveau questionnaire"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'fr' and p.body = $q$Bien que les résultats de l’enquête semblent encourageants, les auteurs invitent à la prudence : l’échantillon est restreint et les participants ont été sélectionnés sur la base du volontariat, ce qui pourrait fausser les conclusions. Une étude plus large est donc jugée indispensable.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'de', 0, 'r', p.id, $q$Wen besucht Anna am Wochenende?$q$, $q$["Ihre Oma", "Ihren Bruder", "Ihre Lehrerin"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'de' and p.body = $q$Anna wohnt in Berlin. Sie hat einen Bruder und eine Schwester. Am Wochenende besucht sie ihre Oma. Sie backen zusammen einen Kuchen.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'de', 0, 'r', p.id, $q$Was machen sie zusammen?$q$, $q$["Sie backen einen Kuchen", "Sie gehen einkaufen", "Sie sehen fern"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'de' and p.body = $q$Anna wohnt in Berlin. Sie hat einen Bruder und eine Schwester. Am Wochenende besucht sie ihre Oma. Sie backen zusammen einen Kuchen.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'de', 1, 'r', p.id, $q$Warum ist Murat zu Hause geblieben?$q$, $q$["Das Wetter war schlecht", "Er war krank", "Er hatte keine Zeit"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'de' and p.body = $q$Gestern war das Wetter schlecht, deshalb ist Murat zu Hause geblieben. Er hat ein Buch gelesen und seiner Freundin eine Nachricht geschrieben. Am Abend hat er für alle Spaghetti gekocht.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'de', 1, 'r', p.id, $q$Was hat er am Abend gemacht?$q$, $q$["Er hat Spaghetti gekocht", "Er hat Freunde besucht", "Er hat Hausaufgaben gemacht"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'de' and p.body = $q$Gestern war das Wetter schlecht, deshalb ist Murat zu Hause geblieben. Er hat ein Buch gelesen und seiner Freundin eine Nachricht geschrieben. Am Abend hat er für alle Spaghetti gekocht.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'de', 2, 'r', p.id, $q$Was ist ein Vorteil?$q$, $q$["Man spart Fahrzeit", "Man verdient mehr", "Man hat mehr Kollegen"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'de' and p.body = $q$Immer mehr Menschen arbeiten zeitweise von zu Hause. Das spart Fahrzeit und viele fühlen sich konzentrierter. Manche vermissen jedoch den Kontakt zu den Kollegen, deshalb bitten viele Firmen ihre Mitarbeiter, zu wichtigen Besprechungen ins Büro zu kommen.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'de', 2, 'r', p.id, $q$Warum sollen Mitarbeiter manchmal ins Büro kommen?$q$, $q$["Für wichtige Besprechungen", "Weil das Internet fehlt", "Um Urlaub zu nehmen"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'de' and p.body = $q$Immer mehr Menschen arbeiten zeitweise von zu Hause. Das spart Fahrzeit und viele fühlen sich konzentrierter. Manche vermissen jedoch den Kontakt zu den Kollegen, deshalb bitten viele Firmen ihre Mitarbeiter, zu wichtigen Besprechungen ins Büro zu kommen.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'de', 3, 'r', p.id, $q$Was fordern die Einzelhändler?$q$, $q$["Eine Testphase", "Ein dauerhaftes Verbot", "Mehr Parkplätze"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'de' and p.body = $q$Die Stadt plant, im Zentrum an Wochenenden keine Autos mehr zuzulassen. Befürworter erhoffen sich weniger Lärm und sauberere Luft. Einzelhändler befürchten dagegen sinkende Umsätze und fordern, die Maßnahme zunächst in einer Testphase auszuprobieren.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'de', 3, 'r', p.id, $q$Was erhoffen sich die Befürworter?$q$, $q$["Weniger Lärm und bessere Luft", "Mehr Umsatz", "Schnellere Busse"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'de' and p.body = $q$Die Stadt plant, im Zentrum an Wochenenden keine Autos mehr zuzulassen. Befürworter erhoffen sich weniger Lärm und sauberere Luft. Einzelhändler befürchten dagegen sinkende Umsätze und fordern, die Maßnahme zunächst in einer Testphase auszuprobieren.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'de', 4, 'r', p.id, $q$Wovor warnen die Autoren?$q$, $q$["Vor dem Schluss, dass Schlaf allein die Noten verbessert", "Vor zu langem Schlaf", "Vor schlechten Noten"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'de' and p.body = $q$Obwohl die Studie einen Zusammenhang zwischen Schlafdauer und Schulnoten festgestellt hat, warnen die Autoren vor voreiligen Schlüssen. Schüler, die länger schlafen, haben möglicherweise auch ein stabileres Umfeld, das ihre Leistungen unabhängig vom Schlaf beeinflusst. Vor einer Änderung der Unterrichtszeiten seien kontrollierte Experimente nötig.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'de', 4, 'r', p.id, $q$Was verlangen die Autoren vor einer Änderung der Unterrichtszeiten?$q$, $q$["Kontrollierte Experimente", "Längere Ferien", "Mehr Hausaufgaben"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'de' and p.body = $q$Obwohl die Studie einen Zusammenhang zwischen Schlafdauer und Schulnoten festgestellt hat, warnen die Autoren vor voreiligen Schlüssen. Schüler, die länger schlafen, haben möglicherweise auch ein stabileres Umfeld, das ihre Leistungen unabhängig vom Schlaf beeinflusst. Vor einer Änderung der Unterrichtszeiten seien kontrollierte Experimente nötig.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'es', 0, 'r', p.id, $q$¿Con quién va Pablo al colegio?$q$, $q$["Con su hermana", "Con su gato", "Con su padre"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'es' and p.body = $q$Pablo tiene diez años. Vive en Madrid con sus padres y su gato. Cada mañana va al colegio con su hermana. Por la tarde juega al fútbol en el parque.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'es', 0, 'r', p.id, $q$¿Dónde juega al fútbol?$q$, $q$["En el parque", "En el colegio", "En casa"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'es' and p.body = $q$Pablo tiene diez años. Vive en Madrid con sus padres y su gato. Cada mañana va al colegio con su hermana. Por la tarde juega al fútbol en el parque.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'es', 1, 'r', p.id, $q$¿Por qué volvió Lucía?$q$, $q$["Tenía un examen el lunes", "Estaba enferma", "Perdió el tren"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'es' and p.body = $q$El sábado pasado, Lucía visitó a su abuela en el campo. Hacía buen tiempo, así que comieron en el jardín y después recogieron manzanas. Lucía quería quedarse más tiempo, pero tuvo que volver en tren porque tenía un examen el lunes.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'es', 1, 'r', p.id, $q$¿Qué hicieron después de comer?$q$, $q$["Recogieron manzanas", "Fueron al cine", "Cogieron el tren"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'es' and p.body = $q$El sábado pasado, Lucía visitó a su abuela en el campo. Hacía buen tiempo, así que comieron en el jardín y después recogieron manzanas. Lucía quería quedarse más tiempo, pero tuvo que volver en tren porque tenía un examen el lunes.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'es', 2, 'r', p.id, $q$¿Qué ventaja se menciona?$q$, $q$["Ahorran tiempo en los desplazamientos", "Ganan más dinero", "Tienen más vacaciones"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'es' and p.body = $q$Cada vez más personas trabajan desde casa algunos días a la semana. Ahorran tiempo en los desplazamientos y muchos dicen que se concentran mejor. Sin embargo, algunos echan de menos el contacto con sus compañeros, por eso varias empresas piden que acudan a la oficina para las reuniones importantes.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'es', 2, 'r', p.id, $q$¿Por qué algunas empresas piden ir a la oficina?$q$, $q$["Para las reuniones importantes", "Porque no hay internet en casa", "Para controlar las vacaciones"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'es' and p.body = $q$Cada vez más personas trabajan desde casa algunos días a la semana. Ahorran tiempo en los desplazamientos y muchos dicen que se concentran mejor. Sin embargo, algunos echan de menos el contacto con sus compañeros, por eso varias empresas piden que acudan a la oficina para las reuniones importantes.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'es', 3, 'r', p.id, $q$¿Qué piden los comerciantes?$q$, $q$["Una fase de prueba", "Una prohibición inmediata", "Más aparcamientos gratis"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'es' and p.body = $q$El ayuntamiento quiere prohibir el tráfico de coches en el centro los fines de semana. Quienes apoyan la medida creen que reducirá la contaminación y hará las calles más seguras. Los comerciantes, en cambio, temen perder clientes y piden una fase de prueba antes de aprobar la prohibición definitiva.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'es', 3, 'r', p.id, $q$¿Qué argumento a favor se menciona?$q$, $q$["Reduciría la contaminación", "Aumentaría las ventas", "Bajaría los impuestos"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'es' and p.body = $q$El ayuntamiento quiere prohibir el tráfico de coches en el centro los fines de semana. Quienes apoyan la medida creen que reducirá la contaminación y hará las calles más seguras. Los comerciantes, en cambio, temen perder clientes y piden una fase de prueba antes de aprobar la prohibición definitiva.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'es', 4, 'r', p.id, $q$¿Contra qué advierten los autores?$q$, $q$["Concluir que dormir más causa por sí solo mejores notas", "Dormir muy pocas horas", "Ignorar los horarios escolares"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'es' and p.body = $q$Aunque el estudio halló una relación entre las horas de sueño y el rendimiento escolar, los autores advierten contra sacar conclusiones precipitadas. Los alumnos que duermen más pueden tener, por ejemplo, un entorno familiar más estable, un factor que influye en las notas por sí mismo. Antes de modificar los horarios escolares, recomiendan realizar experimentos controlados.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;
insert into public.placement_questions (language, level, kind, passage_id, prompt, options, correct)
select 'es', 4, 'r', p.id, $q$¿Qué recomiendan antes de cambiar los horarios?$q$, $q$["Experimentos controlados", "Más horas de clase", "Reducir las vacaciones"]$q$::jsonb, 0 from public.placement_passages p where p.language = 'es' and p.body = $q$Aunque el estudio halló una relación entre las horas de sueño y el rendimiento escolar, los autores advierten contra sacar conclusiones precipitadas. Los alumnos que duermen más pueden tener, por ejemplo, un entorno familiar más estable, un factor que influye en las notas por sí mismo. Antes de modificar los horarios escolares, recomiendan realizar experimentos controlados.$q$
on conflict (language, prompt) do update set level = excluded.level, kind = 'r', passage_id = excluded.passage_id, options = excluded.options, correct = excluded.correct;

create or replace function public._placement_question_json(q public.placement_questions, p_pos integer, p_total integer)
returns jsonb language sql volatile security definer set search_path = public as $$
  select jsonb_build_object(
    'id', q.id, 'kind', q.kind, 'prompt', q.prompt, 'position', p_pos, 'total', p_total,
    'passage', (select body from public.placement_passages where id = q.passage_id),
    'options', (select jsonb_agg(jsonb_build_object('i', o.i - 1, 't', o.t) order by random())
                  from jsonb_array_elements_text(q.options) with ordinality as o(t, i)));
$$;

create or replace function public._placement_pick(s public.placement_sessions)
returns public.placement_questions language plpgsql volatile security definer set search_path = public as $$
declare v_q public.placement_questions; v_pass integer;
begin
  if s.step < 10 then
    select q.* into v_q from public.placement_questions q
     where q.language = s.language and q.kind = case when s.step % 2 = 0 then 'g' else 'v' end
       and not exists (select 1 from public.placement_answers a where a.session_id = s.id and a.question_id = q.id)
     order by abs(q.level - s.level), random() limit 1;
  elsif s.step = 10 then
    select p.id into v_pass from public.placement_passages p where p.language = s.language order by abs(p.level - s.level), random() limit 1;
    select q.* into v_q from public.placement_questions q where q.passage_id = v_pass order by q.id limit 1;
  else
    select q.* into v_q from public.placement_questions q
     where q.passage_id = (select q2.passage_id from public.placement_questions q2
                            join public.placement_answers a on a.question_id = q2.id and a.session_id = s.id and a.position = 10)
       and not exists (select 1 from public.placement_answers a where a.session_id = s.id and a.question_id = q.id)
     order by q.id limit 1;
  end if;
  if v_q.id is null then raise exception 'no_question'; end if;
  return v_q;
end;
$$;

create or replace function public.placement_start(p_language text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare s public.placement_sessions; q public.placement_questions;
begin
  if p_language is null or p_language not in ('en', 'fr', 'de', 'es') then raise exception 'invalid_language'; end if;
  delete from public.placement_sessions where status <> 'finished' and started_at < now() - interval '3 days';
  if (select count(*) from public.placement_sessions where started_at > now() - interval '1 hour') > 600 then raise exception 'busy'; end if;
  insert into public.placement_sessions (language) values (p_language) returning * into s;
  q := public._placement_pick(s);
  update public.placement_sessions set pending_question = q.id where id = s.id;
  return jsonb_build_object('session', s.id, 'question', public._placement_question_json(q, 0, 12));
end;
$$;

create or replace function public.placement_answer(p_session uuid, p_question integer, p_choice integer)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare s public.placement_sessions; q public.placement_questions; v_ok boolean; nq public.placement_questions;
begin
  select * into s from public.placement_sessions where id = p_session for update;
  if not found then raise exception 'session_not_found'; end if;
  if s.status <> 'active' then raise exception 'session_closed'; end if;
  if now() - s.started_at > interval '40 minutes' then raise exception 'expired'; end if;
  if s.pending_question is distinct from p_question then raise exception 'wrong_question'; end if;
  select * into q from public.placement_questions where id = p_question;
  if p_choice is null or p_choice < 0 or p_choice >= jsonb_array_length(q.options) then raise exception 'invalid_choice'; end if;
  v_ok := (p_choice = q.correct);
  insert into public.placement_answers (session_id, question_id, position, level, kind, correct) values (s.id, q.id, s.step, q.level, q.kind, v_ok);
  s.level := greatest(0, least(4, s.level + case when v_ok then 1 else -1 end));
  s.step := s.step + 1;
  if s.step >= 12 then
    update public.placement_sessions set level = s.level, step = s.step, pending_question = null, status = 'mcq_done' where id = s.id;
    return jsonb_build_object('done', true);
  end if;
  nq := public._placement_pick(s);
  update public.placement_sessions set level = s.level, step = s.step, pending_question = nq.id where id = s.id;
  return jsonb_build_object('done', false, 'question', public._placement_question_json(nq, s.step, 12));
end;
$$;

create or replace function public.placement_mcq_result(p_session uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare s public.placement_sessions; v_maxc integer; v_ab integer;
begin
  select * into s from public.placement_sessions where id = p_session;
  if not found then raise exception 'session_not_found'; end if;
  if s.status not in ('mcq_done', 'finished') then raise exception 'not_ready'; end if;
  select coalesce(max(level) filter (where correct), 0) into v_maxc from public.placement_answers where session_id = p_session;
  v_ab := greatest(0, least(4, round((s.level + v_maxc) / 2.0)::int));
  return (
    select jsonb_build_object(
      'language', s.language, 'status', s.status, 'answered', count(*), 'started_at', s.started_at, 'ability', v_ab,
      'grammar',    coalesce(round(100.0 * sum(case when correct then level + 1 else 0 end) filter (where kind = 'g') / nullif(sum(level + 1) filter (where kind = 'g'), 0)), 0),
      'vocabulary', coalesce(round(100.0 * sum(case when correct then level + 1 else 0 end) filter (where kind = 'v') / nullif(sum(level + 1) filter (where kind = 'v'), 0)), 0),
      'reading',    coalesce(round(100.0 * sum(case when correct then level + 1 else 0 end) filter (where kind = 'r') / nullif(sum(level + 1) filter (where kind = 'r'), 0)), 0),
      'mcq',        coalesce(round(100.0 * sum(case when correct then level + 1 else 0 end) / nullif(sum(level + 1), 0)), 0))
    from public.placement_answers where session_id = p_session);
end;
$$;

create or replace function public.placement_finish(
  p_session uuid, p_name text, p_phone text, p_cefr text, p_confidence integer, p_grammar integer, p_vocabulary integer,
  p_reading integer, p_writing integer, p_mcq integer, p_feedback text, p_sample text, p_ai boolean)
returns uuid language plpgsql volatile security definer set search_path = public as $$
declare s public.placement_sessions; v_id uuid;
begin
  select * into s from public.placement_sessions where id = p_session for update;
  if not found then raise exception 'session_not_found'; end if;
  if s.status = 'finished' then raise exception 'already_finished'; end if;
  if s.status <> 'mcq_done' then raise exception 'not_ready'; end if;
  p_name := btrim(coalesce(p_name, '')); p_phone := btrim(coalesce(p_phone, ''));
  if char_length(p_name) not between 2 and 100 then raise exception 'invalid_name'; end if;
  if p_phone !~ '^\+?[0-9 ()-]{8,20}$' then raise exception 'invalid_phone'; end if;
  if p_cefr not in ('A1', 'A2', 'B1', 'B2', 'C1', 'C2') then raise exception 'invalid_level'; end if;
  insert into public.placement_results (full_name, phone, language, cefr_level, confidence, grammar_score, vocabulary_score, reading_score,
                                        writing_score, mcq_score, feedback, writing_sample, ai_graded, session_id)
  values (p_name, p_phone, case s.language when 'en' then 'English' when 'fr' then 'French' when 'de' then 'German' else 'Spanish' end,
          p_cefr, least(100, greatest(0, p_confidence)), least(100, greatest(0, p_grammar)), least(100, greatest(0, p_vocabulary)),
          least(100, greatest(0, p_reading)), least(100, greatest(0, p_writing)), least(100, greatest(0, p_mcq)),
          left(p_feedback, 1000), left(p_sample, 2000), coalesce(p_ai, false), s.id)
  returning id into v_id;
  update public.placement_sessions set status = 'finished', finished_at = now(), result_id = v_id where id = s.id;
  return v_id;
end;
$$;

revoke all on function public._placement_question_json(public.placement_questions, integer, integer), public._placement_pick(public.placement_sessions),
  public.placement_start(text), public.placement_answer(uuid, integer, integer), public.placement_mcq_result(uuid),
  public.placement_finish(uuid, text, text, text, integer, integer, integer, integer, integer, integer, text, text, boolean) from public, anon, authenticated;
grant execute on function public.placement_start(text), public.placement_answer(uuid, integer, integer) to anon, authenticated;
grant execute on function public.placement_mcq_result(uuid),
  public.placement_finish(uuid, text, text, text, integer, integer, integer, integer, integer, integer, text, text, boolean) to service_role;
revoke all on function public.save_placement_result(text, text, text, text, int, int, int, int, int, text, text, boolean) from public, anon, authenticated;


-- ===== 012 marketing + management =====
create or replace function public.phone_key(p text)
returns text language sql immutable as $$
  select nullif(right(regexp_replace(coalesce(p, ''), '\D', '', 'g'), 9), '');
$$;

create table if not exists public.campaigns (
  id             uuid primary key default gen_random_uuid(),
  name           text not null check (char_length(btrim(name)) between 1 and 120),
  channel        text not null check (channel in ('facebook', 'instagram', 'tiktok', 'whatsapp', 'google', 'flyers', 'radio', 'school_visit', 'referral', 'other')),
  start_date     date not null,
  end_date       date,
  budget_planned numeric(10, 2) not null default 0 check (budget_planned >= 0 and budget_planned <= 10000000),
  goal           text check (goal is null or char_length(goal) <= 300),
  status         text not null default 'planned' check (status in ('planned', 'running', 'done', 'cancelled')),
  notes          text check (notes is null or char_length(notes) <= 1000),
  created_by     uuid default auth.uid() references auth.users (id) on delete set null,
  created_at     timestamptz not null default now(),
  constraint campaign_dates check (end_date is null or end_date >= start_date)
);
create index if not exists campaigns_start_idx on public.campaigns (start_date desc);

create table if not exists public.leads (
  id             uuid primary key default gen_random_uuid(),
  full_name      text not null check (char_length(btrim(full_name)) between 2 and 100),
  phone          text check (phone is null or phone ~ '^\+?[0-9 ()-]{8,20}$'),
  phone_key      text generated always as (public.phone_key(phone)) stored,
  language       text check (language is null or language in ('German', 'French', 'English', 'Spanish', 'Web Dev')),
  level          text check (level is null or level in ('A1', 'A2', 'B1', 'B2', 'C1', 'C2')),
  source         text not null default 'other' check (source in ('facebook', 'instagram', 'tiktok', 'whatsapp', 'google', 'walk_in', 'referral', 'flyers', 'website', 'placement_test', 'other')),
  status         text not null default 'new' check (status in ('new', 'contacted', 'trial', 'enrolled', 'lost')),
  campaign_id    uuid references public.campaigns (id) on delete set null,
  student_id     uuid references public.students (id) on delete set null,
  notes          text check (notes is null or char_length(notes) <= 1000),
  lost_reason    text check (lost_reason is null or char_length(lost_reason) <= 200),
  next_follow_up date,
  enrolled_at    timestamptz,
  created_by     uuid default auth.uid() references auth.users (id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists leads_status_idx on public.leads (status, next_follow_up);
create index if not exists leads_phone_key_idx on public.leads (phone_key);
create index if not exists leads_created_idx on public.leads (created_at desc);

create or replace function public.leads_normalise()
returns trigger language plpgsql set search_path = public as $$
begin
  new.full_name := btrim(new.full_name);
  new.updated_at := now();
  if new.status = 'enrolled' and new.enrolled_at is null then new.enrolled_at := now(); end if;
  if new.status <> 'enrolled' then new.enrolled_at := null; end if;
  if new.status <> 'lost' then new.lost_reason := null; end if;
  if new.status in ('enrolled', 'lost') then new.next_follow_up := null; end if;
  return new;
end;
$$;
drop trigger if exists leads_before on public.leads;
create trigger leads_before before insert or update on public.leads
  for each row execute function public.leads_normalise();

create table if not exists public.lead_notes (
  id         uuid primary key default gen_random_uuid(),
  lead_id    uuid not null references public.leads (id) on delete cascade,
  kind       text not null default 'note' check (kind in ('note', 'call', 'whatsapp', 'visit')),
  note       text not null check (char_length(btrim(note)) between 1 and 500),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists lead_notes_lead_idx on public.lead_notes (lead_id, created_at desc);

create or replace function public.link_lead_on_student()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.session_id is not null and public.phone_key(new.phone) is not null then
    update public.leads set status = 'enrolled', student_id = new.id
     where id = (select id from public.leads
                  where phone_key = public.phone_key(new.phone) and student_id is null and status <> 'enrolled'
                  order by created_at desc limit 1);
  end if;
  return new;
end;
$$;
drop trigger if exists students_link_lead on public.students;
create trigger students_link_lead after insert or update of session_id on public.students
  for each row execute function public.link_lead_on_student();

create or replace function public.lead_from_placement()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_key text := public.phone_key(new.phone); v_id uuid;
begin
  begin
    if v_key is not null then
      select id into v_id from public.leads where phone_key = v_key and status in ('new', 'contacted', 'trial') order by created_at desc limit 1;
    end if;
    if v_id is not null then
      update public.leads set status = 'trial', level = coalesce(level, new.cefr_level) where id = v_id and status in ('new', 'contacted');
    elsif not exists (select 1 from public.leads where phone_key = v_key and v_key is not null and status = 'enrolled') then
      insert into public.leads (full_name, phone, language, level, source, status, notes, next_follow_up)
      values (left(btrim(new.full_name), 100),
              case when new.phone ~ '^\+?[0-9 ()-]{8,20}$' then new.phone end,
              case when new.language in ('German', 'French', 'English', 'Spanish', 'Web Dev') then new.language end,
              new.cefr_level, 'placement_test', 'trial',
              'Placement test result: ' || new.cefr_level, (now() at time zone 'Africa/Casablanca')::date + 1);
    end if;
  exception when others then
    null;
  end;
  return new;
end;
$$;
drop trigger if exists placement_to_lead on public.placement_results;
create trigger placement_to_lead after insert on public.placement_results
  for each row execute function public.lead_from_placement();

create table if not exists public.expenses (
  id          uuid primary key default gen_random_uuid(),
  spent_on    date not null default ((now() at time zone 'Africa/Casablanca')::date),
  category    text not null check (category in ('rent', 'salaries', 'utilities', 'marketing', 'supplies', 'maintenance', 'equipment', 'taxes', 'other')),
  amount      numeric(10, 2) not null check (amount > 0 and amount <= 10000000),
  description text check (description is null or char_length(description) <= 200),
  campaign_id uuid references public.campaigns (id) on delete set null,
  teacher_id  uuid references public.teachers (id) on delete set null,
  pay_month   date check (pay_month is null or pay_month = date_trunc('month', pay_month)::date),
  created_by  uuid default auth.uid() references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  constraint pay_month_is_salary check (pay_month is null or category = 'salaries')
);
create index if not exists expenses_date_idx on public.expenses (spent_on desc);
create unique index if not exists expenses_one_salary_per_month on public.expenses (teacher_id, pay_month) where pay_month is not null and teacher_id is not null;

create table if not exists public.teacher_rates (
  teacher_id  uuid primary key references public.teachers (id) on delete cascade,
  hourly_rate numeric(8, 2) not null default 0 check (hourly_rate >= 0 and hourly_rate <= 5000),
  updated_at  timestamptz not null default now()
);

create table if not exists public.tasks (
  id         uuid primary key default gen_random_uuid(),
  title      text not null check (char_length(btrim(title)) between 1 and 160),
  details    text check (details is null or char_length(details) <= 1000),
  owner      text check (owner is null or char_length(owner) <= 80),
  due_date   date,
  priority   text not null default 'normal' check (priority in ('low', 'normal', 'high')),
  status     text not null default 'open' check (status in ('open', 'done')),
  done_at    timestamptz,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists tasks_status_idx on public.tasks (status, due_date);

create or replace function public.tasks_normalise()
returns trigger language plpgsql set search_path = public as $$
begin
  new.title := btrim(new.title);
  if new.status = 'done' and new.done_at is null then new.done_at := now(); end if;
  if new.status = 'open' then new.done_at := null; end if;
  return new;
end;
$$;
drop trigger if exists tasks_before on public.tasks;
create trigger tasks_before before insert or update on public.tasks
  for each row execute function public.tasks_normalise();

create table if not exists public.equipment_items (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(btrim(name)) between 1 and 120),
  category   text not null default 'other' check (category in ('furniture', 'electronics', 'books', 'teaching_aids', 'safety', 'other')),
  room       smallint check (room is null or room between 1 and 6),
  quantity   integer not null default 1 check (quantity between 1 and 10000),
  condition  text not null default 'good' check (condition in ('good', 'fair', 'needs_repair', 'broken')),
  next_check date,
  notes      text check (notes is null or char_length(notes) <= 300),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.marketing_plans (
  id           uuid primary key default gen_random_uuid(),
  title        text not null check (char_length(btrim(title)) between 1 and 140),
  period_month date,
  language     text not null default 'en' check (language in ('en', 'fr', 'ar')),
  content      text not null check (char_length(content) between 1 and 30000),
  inputs       jsonb,
  created_by   uuid default auth.uid() references auth.users (id) on delete set null,
  created_at   timestamptz not null default now()
);

do $$
declare t text;
begin
  foreach t in array array['campaigns', 'leads', 'lead_notes', 'expenses', 'teacher_rates', 'tasks', 'equipment_items', 'marketing_plans'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end $$;

drop policy if exists "staff full access" on public.campaigns;
create policy "staff full access" on public.campaigns for all to authenticated using (public.is_staff()) with check (public.is_staff());
drop policy if exists "staff full access" on public.leads;
create policy "staff full access" on public.leads for all to authenticated using (public.is_staff()) with check (public.is_staff());
drop policy if exists "staff read" on public.lead_notes;
create policy "staff read" on public.lead_notes for select to authenticated using (public.is_staff());
drop policy if exists "staff add" on public.lead_notes;
create policy "staff add" on public.lead_notes for insert to authenticated with check (public.is_staff());
drop policy if exists "staff full access" on public.tasks;
create policy "staff full access" on public.tasks for all to authenticated using (public.is_staff()) with check (public.is_staff());
drop policy if exists "staff full access" on public.equipment_items;
create policy "staff full access" on public.equipment_items for all to authenticated using (public.is_staff()) with check (public.is_staff());
drop policy if exists "staff full access" on public.marketing_plans;
create policy "staff full access" on public.marketing_plans for all to authenticated using (public.is_staff()) with check (public.is_staff());

drop policy if exists "admin only" on public.expenses;
create policy "admin only" on public.expenses for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admin only" on public.teacher_rates;
create policy "admin only" on public.teacher_rates for all to authenticated using (public.is_admin()) with check (public.is_admin());

create or replace function public.payroll_overview(p_month date)
returns table (teacher_id uuid, full_name text, hourly_rate numeric, lessons integer, hours numeric, amount numeric,
               paid boolean, paid_on date, paid_amount numeric)
language plpgsql stable security definer set search_path = public as $$
declare m date := date_trunc('month', coalesce(p_month, (now() at time zone 'Africa/Casablanca')::date))::date;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  return query
  select t.id, t.full_name, coalesce(r.hourly_rate, 0)::numeric,
         coalesce(l.n, 0)::integer, round(coalesce(l.mins, 0) / 60.0, 2),
         round(coalesce(l.mins, 0) / 60.0 * coalesce(r.hourly_rate, 0), 2),
         e.id is not null, e.spent_on, e.amount
    from public.teachers t
    left join public.teacher_rates r on r.teacher_id = t.id
    left join lateral (
      select count(*) as n, sum(s.dur_min) as mins
        from public.lesson_logs ll join public.timetable_sessions s on s.id = ll.session_id
       where s.teacher = t.full_name and ll.lesson_date >= m and ll.lesson_date < (m + interval '1 month')::date
    ) l on true
    left join public.expenses e on e.teacher_id = t.id and e.pay_month = m
   where t.active or coalesce(l.n, 0) > 0 or e.id is not null
   order by t.full_name;
end;
$$;

create or replace function public.pay_teacher(p_teacher uuid, p_month date)
returns uuid language plpgsql security definer set search_path = public as $$
declare m date := date_trunc('month', p_month)::date; v_row record; v_id uuid;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if m > date_trunc('month', (now() at time zone 'Africa/Casablanca')::date)::date then raise exception 'future_month'; end if;
  select * into v_row from public.payroll_overview(m) where teacher_id = p_teacher;
  if not found then raise exception 'teacher_not_found'; end if;
  if v_row.paid then raise exception 'already_paid'; end if;
  if v_row.amount <= 0 then raise exception 'nothing_to_pay'; end if;
  insert into public.expenses (category, amount, description, teacher_id, pay_month)
  values ('salaries', v_row.amount, 'Salary ' || v_row.full_name || ' ' || to_char(m, 'YYYY-MM') || ' (' || v_row.hours || ' h)', p_teacher, m)
  returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.finance_monthly(p_months integer default 12)
returns table (month date, income numeric, expenses numeric, profit numeric)
language plpgsql stable security definer set search_path = public as $$
declare n integer := least(greatest(coalesce(p_months, 12), 1), 36);
        first_m date := (date_trunc('month', (now() at time zone 'Africa/Casablanca')::date) - ((n - 1) || ' months')::interval)::date;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  return query
  select g.m::date,
         coalesce((select sum(p.amount) from public.payments p where date_trunc('month', p.paid_at at time zone 'Africa/Casablanca')::date = g.m::date), 0),
         coalesce((select sum(e.amount) from public.expenses e where date_trunc('month', e.spent_on)::date = g.m::date), 0),
         coalesce((select sum(p.amount) from public.payments p where date_trunc('month', p.paid_at at time zone 'Africa/Casablanca')::date = g.m::date), 0)
         - coalesce((select sum(e.amount) from public.expenses e where date_trunc('month', e.spent_on)::date = g.m::date), 0)
    from generate_series(first_m, date_trunc('month', (now() at time zone 'Africa/Casablanca')::date)::date, interval '1 month') as g(m)
   order by 1;
end;
$$;

create or replace function public.finance_breakdown(p_from date, p_to date)
returns table (category text, total numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  return query select e.category, sum(e.amount) from public.expenses e where e.spent_on between p_from and p_to group by e.category order by 2 desc;
end;
$$;

create or replace function public.marketing_report(p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v jsonb; adm boolean := public.is_admin(); today date := (now() at time zone 'Africa/Casablanca')::date;
begin
  if not public.is_staff() then raise exception 'forbidden'; end if;
  if p_from is null or p_to is null or p_from > p_to then raise exception 'invalid_period'; end if;
  with l as (
    select * from public.leads where (created_at at time zone 'Africa/Casablanca')::date between p_from and p_to
  ), tot as (
    select count(*) n, count(*) filter (where status = 'enrolled') enrolled, count(*) filter (where status = 'lost') lost,
           count(*) filter (where status in ('new', 'contacted', 'trial')) open_n,
           round(avg(extract(epoch from (enrolled_at - created_at)) / 86400.0) filter (where status = 'enrolled')::numeric, 1) days_to_enrol
      from l
  ), src as (
    select source, count(*) leads, count(*) filter (where status = 'enrolled') enrolled from l group by source
  ), cam as (
    select c.id, c.name, c.channel, c.status, c.start_date, c.end_date, c.budget_planned,
           case when adm then (select coalesce(sum(e.amount), 0) from public.expenses e where e.campaign_id = c.id) end spent,
           (select count(*) from l where l.campaign_id = c.id) leads,
           (select count(*) from l where l.campaign_id = c.id and l.status = 'enrolled') enrolled
      from public.campaigns c where c.start_date <= p_to and coalesce(c.end_date, c.start_date) >= p_from
  )
  select jsonb_build_object(
    'period', jsonb_build_object('from', p_from, 'to', p_to),
    'totals', (select jsonb_build_object('leads', n, 'enrolled', enrolled, 'lost', lost, 'open', open_n,
               'conversion_pct', case when n > 0 then round(enrolled * 100.0 / n, 1) end, 'avg_days_to_enrol', days_to_enrol) from tot),
    'by_source', coalesce((select jsonb_agg(jsonb_build_object('source', source, 'leads', leads, 'enrolled', enrolled,
               'conversion_pct', round(enrolled * 100.0 / leads, 1)) order by leads desc) from src), '[]'::jsonb),
    'by_campaign', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'channel', channel, 'status', status,
               'budget_planned', budget_planned, 'spent', spent, 'leads', leads, 'enrolled', enrolled,
               'cost_per_lead', case when spent is not null and leads > 0 then round(spent / leads, 2) end,
               'cost_per_enrolled', case when spent is not null and enrolled > 0 then round(spent / enrolled, 2) end) order by start_date desc) from cam), '[]'::jsonb),
    'follow_ups_overdue', (select count(*) from public.leads where status in ('new', 'contacted', 'trial') and next_follow_up < today),
    'follow_ups_today', (select count(*) from public.leads where status in ('new', 'contacted', 'trial') and next_follow_up = today),
    'money_visible', adm
  ) into v;
  return v;
end;
$$;

revoke all on function public.phone_key(text) from public, anon;
grant execute on function public.phone_key(text) to authenticated, service_role;
revoke all on function public.leads_normalise(), public.tasks_normalise(), public.link_lead_on_student(), public.lead_from_placement() from public, anon, authenticated;
revoke all on function public.payroll_overview(date), public.pay_teacher(uuid, date), public.finance_monthly(integer), public.finance_breakdown(date, date), public.marketing_report(date, date) from public, anon;
grant execute on function public.payroll_overview(date), public.pay_teacher(uuid, date), public.finance_monthly(integer), public.finance_breakdown(date, date), public.marketing_report(date, date) to authenticated;

do $$ begin
  begin alter publication supabase_realtime add table public.leads;           exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.campaigns;       exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.expenses;        exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.tasks;           exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.equipment_items; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.marketing_plans; exception when duplicate_object then null; end;
exception when undefined_object then null;
end $$;


-- ===== 013 placement result detail =====
create or replace function public.placement_result_detail(p_result uuid)
returns table (pos integer, lvl smallint, kind text, prompt text, correct boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'forbidden'; end if;
  return query
  select a.position, a.level, a.kind, q.prompt, a.correct
    from public.placement_sessions s
    join public.placement_answers a on a.session_id = s.id
    join public.placement_questions q on q.id = a.question_id
   where s.result_id = p_result
   order by a.position;
end;
$$;
revoke all on function public.placement_result_detail(uuid) from public, anon;
grant execute on function public.placement_result_detail(uuid) to authenticated;

-- ===== migration 014: placement test builder (teacher-editable bank, pass marks, listening audio, C2 starter questions) =====
create or replace function public.can_edit_placement()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.staff where user_id = auth.uid() and role in ('admin', 'staff', 'teacher'));
$$;
revoke all on function public.can_edit_placement() from public, anon;
grant execute on function public.can_edit_placement() to authenticated;

delete from public.placement_sessions where status <> 'finished';

alter table public.placement_passages add column if not exists kind text not null default 'reading';
alter table public.placement_passages add column if not exists title text;
alter table public.placement_passages add column if not exists audio_path text;
alter table public.placement_passages add column if not exists active boolean not null default true;
alter table public.placement_passages add column if not exists created_by uuid default auth.uid() references auth.users (id) on delete set null;
alter table public.placement_passages add column if not exists updated_at timestamptz not null default now();
alter table public.placement_passages alter column body drop not null;
alter table public.placement_passages drop constraint if exists placement_passages_level_check;
alter table public.placement_passages add constraint placement_passages_level_check check (level between 0 and 5);
alter table public.placement_passages drop constraint if exists placement_passages_kind_check;
alter table public.placement_passages add constraint placement_passages_kind_check check (kind in ('reading', 'listening'));
alter table public.placement_passages drop constraint if exists placement_passages_content;
alter table public.placement_passages add constraint placement_passages_content check (
  (kind = 'reading' and body is not null and char_length(btrim(body)) between 10 and 3000)
  or (kind = 'listening' and audio_path is not null and audio_path ~ '^[A-Za-z0-9._-]{1,120}$')
);
alter table public.placement_passages drop constraint if exists placement_passages_title_len;
alter table public.placement_passages add constraint placement_passages_title_len check (title is null or char_length(title) <= 120);

alter table public.placement_questions add column if not exists points smallint not null default 1;
alter table public.placement_questions add column if not exists active boolean not null default true;
alter table public.placement_questions add column if not exists created_by uuid default auth.uid() references auth.users (id) on delete set null;
alter table public.placement_questions add column if not exists updated_at timestamptz not null default now();
alter table public.placement_questions drop constraint if exists placement_questions_points_check;
alter table public.placement_questions add constraint placement_questions_points_check check (points between 1 and 10);
alter table public.placement_questions drop constraint if exists placement_questions_level_check;
alter table public.placement_questions add constraint placement_questions_level_check check (level between 0 and 5);
alter table public.placement_questions drop constraint if exists placement_questions_kind_check;
alter table public.placement_questions add constraint placement_questions_kind_check check (kind in ('g', 'v', 'r', 'l'));

create or replace function public.placement_questions_check()
returns trigger language plpgsql set search_path = public as $$
declare v_opts jsonb; v_n integer; v_p public.placement_passages; v_want text;
begin
  new.prompt := btrim(coalesce(new.prompt, ''));
  if char_length(new.prompt) not between 1 and 500 then raise exception 'invalid_prompt'; end if;
  if jsonb_typeof(new.options) <> 'array' then raise exception 'invalid_options'; end if;
  select jsonb_agg(btrim(o.t) order by o.i), count(*) into v_opts, v_n from jsonb_array_elements_text(new.options) with ordinality as o(t, i);
  if v_n is null or v_n not between 2 and 5 then raise exception 'invalid_options'; end if;
  if exists (select 1 from jsonb_array_elements_text(v_opts) x(t) where char_length(x.t) not between 1 and 200) then raise exception 'invalid_options'; end if;
  new.options := v_opts;
  if new.correct < 0 or new.correct >= v_n then raise exception 'invalid_correct'; end if;
  if new.kind in ('g', 'v') then
    if new.passage_id is not null then raise exception 'passage_not_allowed'; end if;
  else
    if new.passage_id is null then raise exception 'passage_required'; end if;
    select * into v_p from public.placement_passages where id = new.passage_id;
    v_want := case new.kind when 'r' then 'reading' else 'listening' end;
    if not found or v_p.language <> new.language or v_p.kind <> v_want then raise exception 'passage_mismatch'; end if;
    new.level := v_p.level;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists placement_questions_before on public.placement_questions;
create trigger placement_questions_before before insert or update on public.placement_questions
  for each row execute function public.placement_questions_check();

create or replace function public.placement_passages_check()
returns trigger language plpgsql set search_path = public as $$
begin
  new.updated_at := now();
  if new.body is not null then new.body := btrim(new.body); end if;
  if tg_op = 'UPDATE' then
    if new.kind <> old.kind or new.language <> old.language then
      if exists (select 1 from public.placement_questions where passage_id = old.id) then raise exception 'passage_has_questions'; end if;
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists placement_passages_before on public.placement_passages;
create trigger placement_passages_before before insert or update on public.placement_passages
  for each row execute function public.placement_passages_check();

create or replace function public.placement_passages_after()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.level <> old.level then update public.placement_questions set level = new.level where passage_id = new.id; end if;
  return new;
end;
$$;
drop trigger if exists placement_passages_level_sync on public.placement_passages;
create trigger placement_passages_level_sync after update of level on public.placement_passages
  for each row execute function public.placement_passages_after();

create table if not exists public.placement_config (
  language          text primary key check (language in ('en', 'fr', 'de', 'es')),
  per_level         smallint not null default 3 check (per_level between 1 and 6),
  reading_passages  smallint not null default 1 check (reading_passages between 0 and 3),
  listening_passages smallint not null default 0 check (listening_passages between 0 and 3),
  writing_enabled   boolean not null default true,
  time_limit_min    smallint not null default 20 check (time_limit_min between 5 and 90),
  updated_at        timestamptz not null default now()
);
create table if not exists public.placement_thresholds (
  language text not null check (language in ('en', 'fr', 'de', 'es')),
  level    smallint not null check (level between 0 and 5),
  min_pct  smallint not null check (min_pct between 0 and 100),
  primary key (language, level)
);
insert into public.placement_config (language) values ('en'), ('fr'), ('de'), ('es') on conflict do nothing;
insert into public.placement_thresholds (language, level, min_pct)
select l.language, v.level, v.pct from (values ('en'), ('fr'), ('de'), ('es')) l(language)
cross join (values (0, 0), (1, 60), (2, 60), (3, 60), (4, 65), (5, 70)) v(level, pct)
on conflict do nothing;

alter table public.placement_sessions add column if not exists writing boolean not null default true;
alter table public.placement_sessions add column if not exists time_limit_min smallint not null default 20;
alter table public.placement_answers add column if not exists choice smallint;
alter table public.placement_answers add column if not exists points smallint not null default 1;
alter table public.placement_results add column if not exists listening_score smallint check (listening_score between 0 and 100);
alter table public.placement_results add column if not exists level_scores jsonb;

create table if not exists public.placement_session_items (
  session_id  uuid not null references public.placement_sessions (id) on delete cascade,
  position    integer not null,
  question_id integer not null references public.placement_questions (id) on delete restrict,
  primary key (session_id, position)
);
create index if not exists placement_session_items_question_idx on public.placement_session_items (question_id);

create or replace function public.placement_question_guard()
returns trigger language plpgsql set search_path = public as $$
begin
  if exists (select 1 from public.placement_answers where question_id = old.id)
     or exists (select 1 from public.placement_session_items where question_id = old.id) then
    raise exception 'in_use';
  end if;
  return old;
end;
$$;
drop trigger if exists placement_questions_guard on public.placement_questions;
create trigger placement_questions_guard before delete on public.placement_questions
  for each row execute function public.placement_question_guard();

alter table public.placement_config enable row level security;
alter table public.placement_thresholds enable row level security;
alter table public.placement_session_items enable row level security;
revoke all on public.placement_config, public.placement_thresholds, public.placement_session_items from anon, authenticated;
revoke all on public.placement_passages, public.placement_questions from anon;
grant select, insert, update, delete on public.placement_passages, public.placement_questions, public.placement_config, public.placement_thresholds to authenticated;
grant usage, select on sequence public.placement_questions_id_seq, public.placement_passages_id_seq to authenticated;

drop policy if exists "builders full access" on public.placement_questions;
create policy "builders full access" on public.placement_questions for all to authenticated using (public.can_edit_placement()) with check (public.can_edit_placement());
drop policy if exists "builders full access" on public.placement_passages;
create policy "builders full access" on public.placement_passages for all to authenticated using (public.can_edit_placement()) with check (public.can_edit_placement());
drop policy if exists "builders full access" on public.placement_config;
create policy "builders full access" on public.placement_config for all to authenticated using (public.can_edit_placement()) with check (public.can_edit_placement());
drop policy if exists "builders full access" on public.placement_thresholds;
create policy "builders full access" on public.placement_thresholds for all to authenticated using (public.can_edit_placement()) with check (public.can_edit_placement());

drop function if exists public._placement_pick(public.placement_sessions);
drop function if exists public.placement_finish(uuid, text, text, text, integer, integer, integer, integer, integer, integer, text, text, boolean);

create or replace function public._placement_question_json(q public.placement_questions, p_pos integer, p_total integer)
returns jsonb language sql volatile security definer set search_path = public as $$
  select jsonb_build_object(
    'id', q.id, 'kind', q.kind, 'prompt', q.prompt, 'position', p_pos, 'total', p_total,
    'passage', case when q.kind = 'r' then (select body from public.placement_passages where id = q.passage_id) end,
    'audio', case when q.kind = 'l' then (select audio_path from public.placement_passages where id = q.passage_id) end,
    'options', (select jsonb_agg(jsonb_build_object('i', o.i - 1, 't', o.t) order by random())
                  from jsonb_array_elements_text(q.options) with ordinality as o(t, i)));
$$;

create or replace function public.placement_start(p_language text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  s public.placement_sessions; cfg public.placement_config; q public.placement_questions;
  v_pos integer := 0; v_lvl integer; r record; v_kind text; v_n integer; v_levels integer[]; v_len integer; v_i integer; v_idx integer; v_pass integer;
begin
  if p_language is null or p_language not in ('en', 'fr', 'de', 'es') then raise exception 'invalid_language'; end if;
  delete from public.placement_sessions where status <> 'finished' and started_at < now() - interval '3 days';
  if (select count(*) from public.placement_sessions where started_at > now() - interval '1 hour') > 600 then raise exception 'busy'; end if;
  select * into cfg from public.placement_config where language = p_language;
  if not found then insert into public.placement_config (language) values (p_language) returning * into cfg; end if;
  insert into public.placement_sessions (language, writing, time_limit_min) values (p_language, cfg.writing_enabled, cfg.time_limit_min) returning * into s;

  for v_lvl in 0..5 loop
    for r in select id from public.placement_questions
              where language = p_language and active and kind in ('g', 'v') and level = v_lvl
              order by random() limit cfg.per_level loop
      v_pos := v_pos + 1;
      insert into public.placement_session_items (session_id, position, question_id) values (s.id, v_pos, r.id);
    end loop;
  end loop;

  foreach v_kind in array array['reading', 'listening'] loop
    v_n := case v_kind when 'reading' then cfg.reading_passages else cfg.listening_passages end;
    continue when v_n = 0;
    select array_agg(distinct p.level order by p.level) into v_levels from public.placement_passages p
     where p.language = p_language and p.kind = v_kind and p.active
       and exists (select 1 from public.placement_questions x where x.passage_id = p.id and x.active);
    continue when v_levels is null;
    v_len := array_length(v_levels, 1);
    v_n := least(v_n, v_len);
    for v_i in 1..v_n loop
      v_idx := case when v_n = 1 then ceil(v_len / 2.0)::int else round(1 + (v_i - 1) * (v_len - 1)::numeric / (v_n - 1))::int end;
      select p.id into v_pass from public.placement_passages p
       where p.language = p_language and p.kind = v_kind and p.active and p.level = v_levels[v_idx]
         and exists (select 1 from public.placement_questions x where x.passage_id = p.id and x.active)
       order by random() limit 1;
      for r in select id from public.placement_questions where passage_id = v_pass and active order by id loop
        v_pos := v_pos + 1;
        insert into public.placement_session_items (session_id, position, question_id) values (s.id, v_pos, r.id);
      end loop;
    end loop;
  end loop;

  if v_pos = 0 then raise exception 'no_questions'; end if;
  select pq.* into q from public.placement_session_items i join public.placement_questions pq on pq.id = i.question_id where i.session_id = s.id and i.position = 1;
  update public.placement_sessions set pending_question = q.id where id = s.id;
  return jsonb_build_object('session', s.id, 'question', public._placement_question_json(q, 0, v_pos),
                            'total', v_pos, 'writing', cfg.writing_enabled, 'minutes', cfg.time_limit_min);
end;
$$;

create or replace function public.placement_answer(p_session uuid, p_question integer, p_choice integer)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare s public.placement_sessions; q public.placement_questions; v_total integer; nq public.placement_questions;
begin
  select * into s from public.placement_sessions where id = p_session for update;
  if not found then raise exception 'session_not_found'; end if;
  if s.status <> 'active' then raise exception 'session_closed'; end if;
  if now() - s.started_at > make_interval(mins => s.time_limit_min + 15) then raise exception 'expired'; end if;
  if s.pending_question is distinct from p_question then raise exception 'wrong_question'; end if;
  select * into q from public.placement_questions where id = p_question;
  if p_choice is null or p_choice < 0 or p_choice >= jsonb_array_length(q.options) then raise exception 'invalid_choice'; end if;
  insert into public.placement_answers (session_id, question_id, position, level, kind, correct, choice, points)
  values (s.id, q.id, s.step, q.level, q.kind, p_choice = q.correct, p_choice, q.points);
  s.step := s.step + 1;
  select count(*) into v_total from public.placement_session_items where session_id = s.id;
  if s.step >= v_total then
    update public.placement_sessions set step = s.step, pending_question = null, status = 'mcq_done' where id = s.id;
    return jsonb_build_object('done', true, 'writing', s.writing);
  end if;
  select pq.* into nq from public.placement_session_items i join public.placement_questions pq on pq.id = i.question_id
   where i.session_id = s.id and i.position = s.step + 1;
  update public.placement_sessions set step = s.step, pending_question = nq.id where id = s.id;
  return jsonb_build_object('done', false, 'question', public._placement_question_json(nq, s.step, v_total));
end;
$$;

create or replace function public.placement_mcq_result(p_session uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare s public.placement_sessions; v_ab integer := 0; v_lvl integer; v_e numeric; v_p numeric; v_min integer; v_scores jsonb := '{}'::jsonb; v_names text[] := array['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
begin
  select * into s from public.placement_sessions where id = p_session;
  if not found then raise exception 'session_not_found'; end if;
  if s.status not in ('mcq_done', 'finished') then raise exception 'not_ready'; end if;
  for v_lvl in 0..5 loop
    select coalesce(sum(case when correct then points else 0 end), 0), coalesce(sum(points), 0) into v_e, v_p from public.placement_answers where session_id = p_session and level = v_lvl;
    continue when v_p = 0;
    v_scores := v_scores || jsonb_build_object(v_names[v_lvl + 1], round(100 * v_e / v_p));
  end loop;
  v_ab := 0;
  for v_lvl in 1..5 loop
    select coalesce(sum(case when correct then points else 0 end), 0), coalesce(sum(points), 0) into v_e, v_p from public.placement_answers where session_id = p_session and level = v_lvl;
    exit when v_p = 0;
    select coalesce((select min_pct from public.placement_thresholds where language = s.language and level = v_lvl), 60) into v_min;
    exit when 100 * v_e < v_min * v_p;
    v_ab := v_lvl;
  end loop;
  return (
    select jsonb_build_object(
      'language', s.language, 'status', s.status, 'answered', count(*), 'started_at', s.started_at, 'ability', v_ab,
      'writing_enabled', s.writing, 'level_scores', v_scores,
      'grammar',    round(100.0 * sum(case when correct then points else 0 end) filter (where kind = 'g') / nullif(sum(points) filter (where kind = 'g'), 0)),
      'vocabulary', round(100.0 * sum(case when correct then points else 0 end) filter (where kind = 'v') / nullif(sum(points) filter (where kind = 'v'), 0)),
      'reading',    round(100.0 * sum(case when correct then points else 0 end) filter (where kind = 'r') / nullif(sum(points) filter (where kind = 'r'), 0)),
      'listening',  round(100.0 * sum(case when correct then points else 0 end) filter (where kind = 'l') / nullif(sum(points) filter (where kind = 'l'), 0)),
      'mcq',        coalesce(round(100.0 * sum(case when correct then points else 0 end) / nullif(sum(points), 0)), 0))
    from public.placement_answers where session_id = p_session);
end;
$$;

create or replace function public.placement_finish(
  p_session uuid, p_name text, p_phone text, p_cefr text, p_confidence integer, p_grammar integer, p_vocabulary integer,
  p_reading integer, p_listening integer, p_writing integer, p_mcq integer, p_feedback text, p_sample text, p_ai boolean, p_level_scores jsonb)
returns uuid language plpgsql volatile security definer set search_path = public as $$
declare s public.placement_sessions; v_id uuid;
begin
  select * into s from public.placement_sessions where id = p_session for update;
  if not found then raise exception 'session_not_found'; end if;
  if s.status = 'finished' then raise exception 'already_finished'; end if;
  if s.status <> 'mcq_done' then raise exception 'not_ready'; end if;
  p_name := btrim(coalesce(p_name, '')); p_phone := btrim(coalesce(p_phone, ''));
  if char_length(p_name) not between 2 and 100 then raise exception 'invalid_name'; end if;
  if p_phone !~ '^\+?[0-9 ()-]{8,20}$' then raise exception 'invalid_phone'; end if;
  if p_cefr not in ('A1', 'A2', 'B1', 'B2', 'C1', 'C2') then raise exception 'invalid_level'; end if;
  insert into public.placement_results (full_name, phone, language, cefr_level, confidence, grammar_score, vocabulary_score, reading_score, listening_score,
                                        writing_score, mcq_score, feedback, writing_sample, ai_graded, session_id, level_scores)
  values (p_name, p_phone, case s.language when 'en' then 'English' when 'fr' then 'French' when 'de' then 'German' else 'Spanish' end,
          p_cefr, least(100, greatest(0, p_confidence)), least(100, greatest(0, p_grammar)), least(100, greatest(0, p_vocabulary)),
          least(100, greatest(0, p_reading)), least(100, greatest(0, p_listening)), least(100, greatest(0, p_writing)), least(100, greatest(0, p_mcq)),
          left(p_feedback, 1000), left(p_sample, 2000), coalesce(p_ai, false), s.id, p_level_scores)
  returning id into v_id;
  update public.placement_sessions set status = 'finished', finished_at = now(), result_id = v_id where id = s.id;
  return v_id;
end;
$$;

drop function if exists public.placement_result_detail(uuid);
create or replace function public.placement_result_detail(p_result uuid)
returns table (pos integer, lvl smallint, kind text, prompt text, correct boolean, points smallint, chosen text, right_answer text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'forbidden'; end if;
  return query
  select a.position, a.level, a.kind, q.prompt, a.correct, a.points,
         case when a.choice is not null then q.options ->> a.choice::int end, q.options ->> q.correct::int
    from public.placement_sessions s
    join public.placement_answers a on a.session_id = s.id
    join public.placement_questions q on q.id = a.question_id
   where s.result_id = p_result
   order by a.position;
end;
$$;

create or replace function public.placement_question_stats(p_language text)
returns table (question_id integer, answered bigint, right_count bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.can_edit_placement() then raise exception 'forbidden'; end if;
  return query
  select a.question_id, count(*), count(*) filter (where a.correct)
    from public.placement_answers a join public.placement_questions q on q.id = a.question_id
   where q.language = p_language group by a.question_id;
end;
$$;

revoke all on function public.placement_questions_check(), public.placement_passages_check(), public.placement_passages_after(), public.placement_question_guard(),
  public._placement_question_json(public.placement_questions, integer, integer), public.placement_start(text), public.placement_answer(uuid, integer, integer),
  public.placement_mcq_result(uuid),
  public.placement_finish(uuid, text, text, text, integer, integer, integer, integer, integer, integer, integer, text, text, boolean, jsonb),
  public.placement_result_detail(uuid), public.placement_question_stats(text) from public, anon, authenticated;
grant execute on function public.placement_start(text), public.placement_answer(uuid, integer, integer) to anon, authenticated;
grant execute on function public.placement_mcq_result(uuid),
  public.placement_finish(uuid, text, text, text, integer, integer, integer, integer, integer, integer, integer, text, text, boolean, jsonb) to service_role;
grant execute on function public.placement_result_detail(uuid), public.placement_question_stats(text) to authenticated;

do $$
begin
  if to_regclass('storage.buckets') is not null then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('placement-audio', 'placement-audio', true, 5242880, array['audio/mpeg', 'audio/mp3', 'audio/mp4', 'audio/x-m4a', 'audio/m4a', 'audio/wav', 'audio/x-wav', 'audio/ogg', 'audio/webm'])
    on conflict (id) do update set public = true, file_size_limit = 5242880,
      allowed_mime_types = array['audio/mpeg', 'audio/mp3', 'audio/mp4', 'audio/x-m4a', 'audio/m4a', 'audio/wav', 'audio/x-wav', 'audio/ogg', 'audio/webm'];
    drop policy if exists "placement audio upload" on storage.objects;
    create policy "placement audio upload" on storage.objects for insert to authenticated with check (bucket_id = 'placement-audio' and public.can_edit_placement());
    drop policy if exists "placement audio update" on storage.objects;
    create policy "placement audio update" on storage.objects for update to authenticated using (bucket_id = 'placement-audio' and public.can_edit_placement());
    drop policy if exists "placement audio delete" on storage.objects;
    create policy "placement audio delete" on storage.objects for delete to authenticated using (bucket_id = 'placement-audio' and public.can_edit_placement());
  end if;
end $$;

insert into public.placement_questions (language, level, kind, prompt, options, correct) values
  ('en', 5, 'g', 'Not until the report had been submitted ___ the error.', '["did they notice", "they noticed", "noticed they"]'::jsonb, 0),
  ('en', 5, 'g', 'Were it not for her intervention, the project ___ long ago.', '["would have collapsed", "would collapse", "had collapsed"]'::jsonb, 0),
  ('en', 5, 'v', 'The politician’s remarks were deliberately ___, leaving the audience unsure of his real position.', '["equivocal", "explicit", "exuberant"]'::jsonb, 0),
  ('fr', 5, 'g', 'Quoi qu’il ___, nous partirons demain.', '["arrive", "arrivera", "arrivait"]'::jsonb, 0),
  ('fr', 5, 'g', 'Je doute qu’il ___ la vérité hier.', '["ait dit", "a dit", "dirait"]'::jsonb, 0),
  ('fr', 5, 'v', 'Ce chercheur est connu pour son esprit ___, capable de voir des liens que personne ne remarque.', '["perspicace", "perplexe", "périssable"]'::jsonb, 0),
  ('de', 5, 'g', 'Hätte er rechtzeitig reagiert, ___ der Schaden vermieden worden.', '["wäre", "würde", "war"]'::jsonb, 0),
  ('de', 5, 'g', 'Er tat so, ___ er nichts gehört hätte.', '["als ob", "weil", "damit"]'::jsonb, 0),
  ('de', 5, 'v', 'Die Verhandlungen sind ins ___ geraten, weil keine Seite nachgeben will.', '["Stocken", "Stechen", "Stehen"]'::jsonb, 0),
  ('es', 5, 'g', 'Aunque ___ mucho dinero, nunca sería feliz así.', '["tuviera", "tengo", "tendré"]'::jsonb, 0),
  ('es', 5, 'g', 'Se lo dije para que ___ cuenta de su error.', '["se diera", "se da", "se dará"]'::jsonb, 0),
  ('es', 5, 'v', 'El abogado presentó un argumento ___ que dejó a todos sin palabras.', '["irrefutable", "irrelevante", "irritable"]'::jsonb, 0)
on conflict (language, prompt) do nothing;

-- ===== migration 015: student progression page =====
create table if not exists public.student_level_log (
  id         bigserial primary key,
  student_id uuid not null references public.students (id) on delete cascade,
  level      text not null check (level in ('A1', 'A2', 'B1', 'B2', 'C1', 'C2')),
  changed_at timestamptz not null default now()
);
create index if not exists student_level_log_student_idx on public.student_level_log (student_id, changed_at);
alter table public.student_level_log enable row level security;
drop policy if exists "staff read level log" on public.student_level_log;
create policy "staff read level log" on public.student_level_log for select to authenticated using (public.is_staff());
grant select on public.student_level_log to authenticated;

create or replace function public._log_student_level()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.level is not null and (tg_op = 'INSERT' or new.level is distinct from old.level) then
    insert into public.student_level_log (student_id, level, changed_at)
    values (new.id, new.level, case when tg_op = 'INSERT' then new.registered_at else now() end);
  end if;
  return new;
end;
$$;
revoke all on function public._log_student_level() from public, anon, authenticated;
drop trigger if exists students_level_log on public.students;
create trigger students_level_log after insert or update of level on public.students
  for each row execute function public._log_student_level();

insert into public.student_level_log (student_id, level, changed_at)
select s.id, s.level, s.registered_at from public.students s
 where s.level is not null and not exists (select 1 from public.student_level_log l where l.student_id = s.id);

create or replace function public.student_progress(p_student uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  st public.students; v_staff boolean := public.is_staff(); v_teacher text; sess public.timetable_sessions;
  j jsonb; v_att jsonb; v_exams jsonb; v_ex jsonb; v_levels jsonb; v_place jsonb; v_pay jsonb;
begin
  if p_student is null then raise exception 'not_found'; end if;
  if not v_staff and not public.is_teacher() then raise exception 'forbidden'; end if;
  select * into st from public.students where id = p_student;
  if not found then raise exception 'not_found'; end if;
  v_teacher := case when v_staff then null else public.my_teacher_name() end;
  select * into sess from public.timetable_sessions where id = st.session_id;
  if not v_staff and (sess.id is null or sess.teacher is distinct from v_teacher) then raise exception 'forbidden'; end if;

  select jsonb_build_object(
    'present', count(*) filter (where a.status = 'present'),
    'late', count(*) filter (where a.status = 'late'),
    'absent', count(*) filter (where a.status = 'absent'),
    'total', count(*),
    'months', coalesce((select jsonb_agg(m order by m->>'month') from (
        select jsonb_build_object('month', to_char(date_trunc('month', b.class_date), 'YYYY-MM'),
               'present', count(*) filter (where b.status = 'present'), 'late', count(*) filter (where b.status = 'late'),
               'absent', count(*) filter (where b.status = 'absent')) m
          from public.attendance_records b join public.timetable_sessions bs on bs.id = b.session_id
         where b.student_id = p_student and (v_staff or bs.teacher = v_teacher)
           and b.class_date >= date_trunc('month', current_date) - interval '5 months'
         group by date_trunc('month', b.class_date)) q), '[]'::jsonb),
    'recent', coalesce((select jsonb_agg(jsonb_build_object('date', r.class_date, 'status', r.status, 'note', r.note) order by r.class_date desc)
        from (select c.class_date, c.status, c.note from public.attendance_records c join public.timetable_sessions cs on cs.id = c.session_id
               where c.student_id = p_student and (v_staff or cs.teacher = v_teacher) order by c.class_date desc limit 12) r), '[]'::jsonb))
    into v_att
    from public.attendance_records a join public.timetable_sessions s2 on s2.id = a.session_id
   where a.student_id = p_student and (v_staff or s2.teacher = v_teacher);

  select coalesce(jsonb_agg(jsonb_build_object('exam_id', e.id, 'title', e.title, 'kind', e.kind, 'date', e.exam_date, 'max', e.max_score,
           'score', r.score, 'absent', r.absent,
           'pct', case when r.score is not null then round(r.score / e.max_score * 100) end,
           'class_avg_pct', (select round(avg(x.score / e.max_score * 100)) from public.exam_results x where x.exam_id = e.id and x.score is not null))
           order by e.exam_date, e.created_at), '[]'::jsonb)
    into v_exams
    from public.exam_results r join public.exams e on e.id = r.exam_id join public.timetable_sessions es on es.id = e.session_id
   where r.student_id = p_student and (v_staff or es.teacher = v_teacher);

  select coalesce(jsonb_agg(jsonb_build_object('title', x.title, 'week', x.week_start, 'sent_at', d.sent_at,
           'submitted_at', u.submitted_at, 'score', u.score, 'feedback', u.feedback, 'graded', u.graded_at is not null)
           order by x.week_start desc), '[]'::jsonb)
    into v_ex
    from public.exercise_deliveries d join public.exercises x on x.id = d.exercise_id
    left join public.exercise_submissions u on u.delivery_id = d.id
   where d.student_id = p_student and (v_staff or public.can_manage_course(x.course_title, x.track, x.level));

  select coalesce(jsonb_agg(jsonb_build_object('level', l.level, 'date', l.changed_at) order by l.changed_at), '[]'::jsonb)
    into v_levels from public.student_level_log l where l.student_id = p_student;

  j := jsonb_build_object(
    'student', jsonb_build_object('id', st.id, 'full_name', st.full_name, 'language', st.language, 'level', st.level, 'track', st.track,
        'status', st.status, 'registered_at', st.registered_at, 'phone', case when v_staff then st.phone end),
    'class', case when sess.id is null then null else jsonb_build_object('title', sess.title, 'teacher', sess.teacher, 'level', sess.level, 'day', sess.day, 'start_min', sess.start_min, 'dur_min', sess.dur_min) end,
    'levels', v_levels, 'attendance', v_att, 'exams', v_exams, 'exercises', v_ex, 'staff_view', v_staff);

  if v_staff then
    select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'date', r.created_at, 'level', r.cefr_level, 'mcq', r.mcq_score, 'writing', r.writing_score) order by r.created_at), '[]'::jsonb)
      into v_place from public.placement_results r where r.student_id = p_student;
    select jsonb_build_object('fee', st.tuition_fee, 'paid', coalesce((select sum(p.amount) from public.payments p where p.student_id = p_student), 0),
             'due_date', st.due_date,
             'recent', coalesce((select jsonb_agg(jsonb_build_object('date', q.paid_at, 'amount', q.amount, 'method', q.method) order by q.paid_at desc)
                          from (select paid_at, amount, method from public.payments where student_id = p_student order by paid_at desc limit 8) q), '[]'::jsonb))
      into v_pay;
    j := j || jsonb_build_object('placement', v_place, 'payments', v_pay);
  end if;
  return j;
end;
$$;
revoke all on function public.student_progress(uuid) from public, anon;
grant execute on function public.student_progress(uuid) to authenticated;

-- ===== migration 016: student portal (phone + WhatsApp code login) =====
create or replace function public._student_progress(p_student uuid, p_mode text, p_teacher text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  st public.students; v_all boolean := p_mode in ('staff', 'self'); v_staff boolean := p_mode = 'staff'; v_self boolean := p_mode = 'self'; v_teacher text := p_teacher; sess public.timetable_sessions;
  j jsonb; v_att jsonb; v_exams jsonb; v_ex jsonb; v_levels jsonb; v_place jsonb; v_pay jsonb;
begin
  select * into st from public.students where id = p_student;
  if not found then raise exception 'not_found'; end if;
  select * into sess from public.timetable_sessions where id = st.session_id;

  select jsonb_build_object(
    'present', count(*) filter (where a.status = 'present'),
    'late', count(*) filter (where a.status = 'late'),
    'absent', count(*) filter (where a.status = 'absent'),
    'total', count(*),
    'months', coalesce((select jsonb_agg(m order by m->>'month') from (
        select jsonb_build_object('month', to_char(date_trunc('month', b.class_date), 'YYYY-MM'),
               'present', count(*) filter (where b.status = 'present'), 'late', count(*) filter (where b.status = 'late'),
               'absent', count(*) filter (where b.status = 'absent')) m
          from public.attendance_records b join public.timetable_sessions bs on bs.id = b.session_id
         where b.student_id = p_student and (v_all or bs.teacher = v_teacher)
           and b.class_date >= date_trunc('month', current_date) - interval '5 months'
         group by date_trunc('month', b.class_date)) q), '[]'::jsonb),
    'recent', coalesce((select jsonb_agg(jsonb_build_object('date', r.class_date, 'status', r.status, 'note', r.note) order by r.class_date desc)
        from (select c.class_date, c.status, c.note from public.attendance_records c join public.timetable_sessions cs on cs.id = c.session_id
               where c.student_id = p_student and (v_all or cs.teacher = v_teacher) order by c.class_date desc limit 12) r), '[]'::jsonb))
    into v_att
    from public.attendance_records a join public.timetable_sessions s2 on s2.id = a.session_id
   where a.student_id = p_student and (v_all or s2.teacher = v_teacher);

  select coalesce(jsonb_agg(jsonb_build_object('exam_id', e.id, 'title', e.title, 'kind', e.kind, 'date', e.exam_date, 'max', e.max_score,
           'score', r.score, 'absent', r.absent,
           'pct', case when r.score is not null then round(r.score / e.max_score * 100) end,
           'class_avg_pct', (select round(avg(x.score / e.max_score * 100)) from public.exam_results x where x.exam_id = e.id and x.score is not null))
           order by e.exam_date, e.created_at), '[]'::jsonb)
    into v_exams
    from public.exam_results r join public.exams e on e.id = r.exam_id join public.timetable_sessions es on es.id = e.session_id
   where r.student_id = p_student and (v_all or es.teacher = v_teacher);

  select coalesce(jsonb_agg(jsonb_build_object('title', x.title, 'week', x.week_start, 'sent_at', d.sent_at,
           'submitted_at', u.submitted_at, 'score', u.score, 'feedback', u.feedback, 'graded', u.graded_at is not null)
           order by x.week_start desc), '[]'::jsonb)
    into v_ex
    from public.exercise_deliveries d join public.exercises x on x.id = d.exercise_id
    left join public.exercise_submissions u on u.delivery_id = d.id
   where d.student_id = p_student and (v_all or public.can_manage_course(x.course_title, x.track, x.level));

  select coalesce(jsonb_agg(jsonb_build_object('level', l.level, 'date', l.changed_at) order by l.changed_at), '[]'::jsonb)
    into v_levels from public.student_level_log l where l.student_id = p_student;

  j := jsonb_build_object(
    'student', jsonb_build_object('id', st.id, 'full_name', st.full_name, 'language', st.language, 'level', st.level, 'track', st.track,
        'status', st.status, 'registered_at', st.registered_at, 'phone', case when v_staff then st.phone end),
    'class', case when sess.id is null then null else jsonb_build_object('title', sess.title, 'teacher', sess.teacher, 'level', sess.level, 'day', sess.day, 'start_min', sess.start_min, 'dur_min', sess.dur_min) end,
    'levels', v_levels, 'attendance', v_att, 'exams', v_exams, 'exercises', v_ex, 'staff_view', v_staff, 'self', v_self);

  if v_all then
    select coalesce(jsonb_agg(jsonb_build_object('id', r.id, 'date', r.created_at, 'level', r.cefr_level, 'mcq', r.mcq_score, 'writing', r.writing_score) order by r.created_at), '[]'::jsonb)
      into v_place from public.placement_results r where r.student_id = p_student;
    select jsonb_build_object('fee', st.tuition_fee, 'paid', coalesce((select sum(p.amount) from public.payments p where p.student_id = p_student), 0),
             'due_date', st.due_date,
             'recent', case when v_self then '[]'::jsonb else coalesce((select jsonb_agg(jsonb_build_object('date', q.paid_at, 'amount', q.amount, 'method', q.method) order by q.paid_at desc)
                          from (select paid_at, amount, method from public.payments where student_id = p_student order by paid_at desc limit 8) q), '[]'::jsonb) end)
      into v_pay;
    j := j || jsonb_build_object('placement', v_place, 'payments', v_pay);
  end if;
  return j;
end;
$$;
revoke all on function public._student_progress(uuid, text, text) from public, anon, authenticated;

create or replace function public.student_progress(p_student uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_staff boolean := public.is_staff(); v_teacher text; v_sess_teacher text;
begin
  if p_student is null then raise exception 'not_found'; end if;
  if not v_staff and not public.is_teacher() then raise exception 'forbidden'; end if;
  if not exists (select 1 from public.students where id = p_student) then raise exception 'not_found'; end if;
  if v_staff then return public._student_progress(p_student, 'staff', null); end if;
  v_teacher := public.my_teacher_name();
  select t.teacher into v_sess_teacher from public.students s join public.timetable_sessions t on t.id = s.session_id where s.id = p_student;
  if v_sess_teacher is distinct from v_teacher then raise exception 'forbidden'; end if;
  return public._student_progress(p_student, 'teacher', v_teacher);
end;
$$;
revoke all on function public.student_progress(uuid) from public, anon;
grant execute on function public.student_progress(uuid) to authenticated;

create or replace function public.student_progress_self(p_student uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from public.students where id = p_student) then raise exception 'not_found'; end if;
  return public._student_progress(p_student, 'self', null);
end;
$$;
revoke all on function public.student_progress_self(uuid) from public, anon, authenticated;
grant execute on function public.student_progress_self(uuid) to service_role;

create table if not exists public.student_otps (
  id         bigserial primary key,
  phone_key  text not null check (char_length(phone_key) = 9),
  code_hash  text not null,
  attempts   smallint not null default 0,
  used       boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists student_otps_key_idx on public.student_otps (phone_key, created_at desc);
alter table public.student_otps enable row level security;   -- no policy, no grant: only the functions below can touch it
revoke all on public.student_otps from anon, authenticated;

create or replace function public.student_otp_create(p_phone text, p_hash text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare k text := public.phone_key(p_phone); n integer; v_students integer;
begin
  if k is null or char_length(k) <> 9 then return jsonb_build_object('status', 'invalid'); end if;
  delete from public.student_otps where created_at < now() - interval '1 day';
  if (select count(*) from public.student_otps where created_at > now() - interval '1 hour') >= 300 then return jsonb_build_object('status', 'busy'); end if;
  select count(*) into n from public.student_otps where phone_key = k and created_at > now() - interval '15 minutes';
  if n >= 3 then return jsonb_build_object('status', 'rate'); end if;
  select count(*) into v_students from public.students where public.phone_key(phone) = k;
  if v_students = 0 then return jsonb_build_object('status', 'none'); end if;   -- nothing is stored or sent for unknown numbers
  update public.student_otps set used = true where phone_key = k and not used;   -- only the newest code works
  insert into public.student_otps (phone_key, code_hash) values (k, p_hash);
  return jsonb_build_object('status', 'ok', 'students', v_students);
end;
$$;

create or replace function public.student_otp_verify(p_phone text, p_hash text)
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare k text := public.phone_key(p_phone); o public.student_otps;
begin
  if k is null or char_length(k) <> 9 then return jsonb_build_object('ok', false); end if;
  select * into o from public.student_otps
   where phone_key = k and not used and attempts < 5 and created_at > now() - interval '10 minutes'
   order by created_at desc limit 1 for update;
  if not found then return jsonb_build_object('ok', false); end if;
  if o.code_hash is distinct from p_hash then
    update public.student_otps set attempts = attempts + 1 where id = o.id;
    return jsonb_build_object('ok', false);
  end if;
  update public.student_otps set used = true where id = o.id;
  return jsonb_build_object('ok', true, 'phone_key', k);
end;
$$;

create or replace function public.students_of_phone(p_key text)
returns table (id uuid, full_name text)
language sql stable security definer set search_path = public as $$
  select s.id, s.full_name from public.students s where public.phone_key(s.phone) = p_key order by s.full_name;
$$;

revoke all on function public.student_otp_create(text, text), public.student_otp_verify(text, text), public.students_of_phone(text) from public, anon, authenticated;
grant execute on function public.student_otp_create(text, text), public.student_otp_verify(text, text), public.students_of_phone(text) to service_role;

-- ===== migration 017: student login with name + password =====
create or replace function public.name_key(p text)
returns text language sql immutable as $$
  select nullif(btrim(regexp_replace(lower(translate(coalesce(p, ''),
    'àáâãäåçèéêëìíîïñòóôõöùúûüýÿÀÁÂÃÄÅÇÈÉÊËÌÍÎÏÑÒÓÔÕÖÙÚÛÜÝ', 'aaaaaaceeeeiiiinooooouuuuyyAAAAAACEEEEIIIINOOOOOUUUUY')), '\s+', ' ', 'g')), '');
$$;

create table if not exists public.student_credentials (
  student_id uuid primary key references public.students (id) on delete cascade,
  pass_hash  text not null,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);
create table if not exists public.student_login_failures (
  id       bigserial primary key,
  name_key text not null,
  at       timestamptz not null default now()
);
create index if not exists student_login_failures_idx on public.student_login_failures (name_key, at desc);
alter table public.student_credentials enable row level security;     -- no policy and no grant: only the functions below touch them
alter table public.student_login_failures enable row level security;
revoke all on public.student_credentials, public.student_login_failures from anon, authenticated;
revoke all on sequence public.student_login_failures_id_seq from anon, authenticated;

create or replace function public.student_set_password(p_student uuid)
returns text language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  alphabet constant text := 'abcdefghjkmnpqrstuvwxyz23456789';
  v text := ''; i int; st public.students;
begin
  if not public.is_staff() then raise exception 'forbidden'; end if;
  select * into st from public.students where id = p_student;
  if not found then raise exception 'not_found'; end if;
  for i in 1..8 loop v := v || substr(alphabet, 1 + (get_byte(gen_random_bytes(1), 0) % 31), 1); end loop;
  insert into public.student_credentials (student_id, pass_hash) values (p_student, crypt(v, gen_salt('bf', 8)))
  on conflict (student_id) do update set pass_hash = excluded.pass_hash, updated_at = now(), updated_by = auth.uid();
  delete from public.student_login_failures where name_key = public.name_key(st.full_name);
  return substr(v, 1, 4) || '-' || substr(v, 5, 4);
end;
$$;

create or replace function public.student_password_info(p_student uuid)
returns timestamptz language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'forbidden'; end if;
  return (select updated_at from public.student_credentials where student_id = p_student);
end;
$$;

create or replace function public.student_password_login(p_name text, p_password text)
returns jsonb language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  k text := public.name_key(p_name); pw text := lower(regexp_replace(coalesce(p_password, ''), '[\s-]', '', 'g')); r record;
begin
  if k is null or char_length(pw) < 4 or char_length(pw) > 64 or char_length(k) > 120 then return jsonb_build_object('status', 'bad'); end if;
  delete from public.student_login_failures where at < now() - interval '1 day';
  if (select count(*) from public.student_login_failures where name_key = k and at > now() - interval '15 minutes') >= 8 then
    return jsonb_build_object('status', 'locked');
  end if;
  for r in select s.id, s.full_name, c.pass_hash from public.students s join public.student_credentials c on c.student_id = s.id
            where public.name_key(s.full_name) = k and s.status <> 'inactive' loop
    if crypt(pw, r.pass_hash) = r.pass_hash then
      delete from public.student_login_failures where name_key = k;
      return jsonb_build_object('status', 'ok', 'id', r.id, 'full_name', r.full_name);
    end if;
  end loop;
  perform crypt(pw, '$2a$08$abcdefghijklmnopqrstuuS3fT3W3p0y1LJ6p7mQWkSaq9M5Pz0yC');   -- same work for unknown names
  insert into public.student_login_failures (name_key) values (k);
  return jsonb_build_object('status', 'bad');
end;
$$;

revoke all on function public.student_set_password(uuid), public.student_password_info(uuid), public.student_password_login(text, text) from public, anon;
grant execute on function public.student_set_password(uuid), public.student_password_info(uuid) to authenticated;
grant execute on function public.student_password_login(text, text) to service_role;
revoke all on function public.student_password_login(text, text) from authenticated;

-- 018 passwords for a class + change own password
create or replace function public.class_set_passwords(p_session uuid, p_only_missing boolean default true)
returns table (student_id uuid, full_name text, phone text, password text)
language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  alphabet constant text := 'abcdefghjkmnpqrstuvwxyz23456789';
  r record; v text; i int; n int := 0;
begin
  if not public.is_staff() then raise exception 'forbidden'; end if;
  for r in select s.id, s.full_name, s.phone from public.students s
            where s.status <> 'inactive'
              and (p_session is null or s.session_id = p_session)
              and (not p_only_missing or not exists (select 1 from public.student_credentials c where c.student_id = s.id))
            order by s.full_name limit 300 loop
    v := '';
    for i in 1..8 loop v := v || substr(alphabet, 1 + (get_byte(gen_random_bytes(1), 0) % 31), 1); end loop;
    insert into public.student_credentials (student_id, pass_hash) values (r.id, crypt(v, gen_salt('bf', 8)))
    on conflict on constraint student_credentials_pkey do update set pass_hash = excluded.pass_hash, updated_at = now(), updated_by = auth.uid();
    delete from public.student_login_failures where name_key = public.name_key(r.full_name);
    student_id := r.id; full_name := r.full_name; phone := r.phone; password := substr(v, 1, 4) || '-' || substr(v, 5, 4);
    return next;
  end loop;
end;
$$;

create or replace function public.class_password_counts(p_session uuid)
returns table (total integer, without_password integer)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'forbidden'; end if;
  return query select count(*)::int, count(*) filter (where not exists (select 1 from public.student_credentials c where c.student_id = s.id))::int
    from public.students s where s.status <> 'inactive' and (p_session is null or s.session_id = p_session);
end;
$$;

create or replace function public.student_change_password(p_student uuid, p_current text, p_new text)
returns jsonb language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  st public.students; c public.student_credentials; k text;
  cur text := lower(regexp_replace(coalesce(p_current, ''), '[\s-]', '', 'g'));
  nw text := lower(regexp_replace(coalesce(p_new, ''), '[\s-]', '', 'g'));
begin
  select * into st from public.students where id = p_student and status <> 'inactive';
  if not found then return jsonb_build_object('status', 'wrong'); end if;
  k := public.name_key(st.full_name);
  if (select count(*) from public.student_login_failures where name_key = k and at > now() - interval '15 minutes') >= 8 then
    return jsonb_build_object('status', 'locked');
  end if;
  select * into c from public.student_credentials where student_id = p_student;
  if not found or char_length(cur) < 4 or crypt(cur, c.pass_hash) <> c.pass_hash then
    insert into public.student_login_failures (name_key) values (k);
    return jsonb_build_object('status', 'wrong');
  end if;
  if char_length(nw) < 8 or char_length(nw) > 64 or nw ~ '^[0-9]+$' or nw = regexp_replace(k, '\s', '', 'g') or nw = cur then
    return jsonb_build_object('status', 'weak');
  end if;
  update public.student_credentials set pass_hash = crypt(nw, gen_salt('bf', 8)), updated_at = now(), updated_by = null where student_id = p_student;
  delete from public.student_login_failures where name_key = k;
  return jsonb_build_object('status', 'ok');
end;
$$;

revoke all on function public.class_set_passwords(uuid, boolean), public.class_password_counts(uuid), public.student_change_password(uuid, text, text) from public, anon;
grant execute on function public.class_set_passwords(uuid, boolean), public.class_password_counts(uuid) to authenticated;
revoke all on function public.student_change_password(uuid, text, text) from authenticated;
grant execute on function public.student_change_password(uuid, text, text) to service_role;
