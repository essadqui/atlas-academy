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
