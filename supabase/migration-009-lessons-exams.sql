-- =====================================================================
--  Migration 009 – Lesson log (what was taught) + Exams (results per student)
--  Run once in Supabase > SQL Editor (after migrations 007 and 008). Safe to run again.
-- =====================================================================

-- ---------------------------------------------------------------- lesson log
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

-- ---------------------------------------------------------------- exams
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

-- a score can never exceed the exam's maximum, and the student must belong to the exam's class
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

-- lowering the maximum below an existing score, or moving an exam to another class, is refused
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

-- the mark sheet of one exam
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

-- save the whole mark sheet; empty score and not absent = clear the entry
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

-- exams + marked counts for the list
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

-- assistant exports (names included, scoped to the caller's classes)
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
