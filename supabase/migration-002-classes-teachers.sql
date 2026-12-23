-- Optional tables/columns if not already created by schema.sql
create table if not exists public.teachers (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  phone text,
  specialty text,
  created_at timestamptz default now()
);

alter table if exists public.students
  add column if not exists session_id uuid references public.timetable_sessions(id) on delete set null;

create index if not exists idx_students_session_id on public.students(session_id);
