-- =====================================================================
--  Migration 008 – MAAMOURA AI assistant (conversations, action log, attendance export)
--  Run once in Supabase > SQL Editor (after migration 007). Safe to run again.
--  The assistant only READS data, always with the signed-in user's own permissions.
-- =====================================================================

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
