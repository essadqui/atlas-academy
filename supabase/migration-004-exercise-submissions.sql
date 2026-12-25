-- =====================================================================
--  Migration 004 – Students answer the weekly exercise online
--  Run once in Supabase > SQL Editor (after migration-003). Safe to run again.
-- =====================================================================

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
