-- =====================================================================
--  Migration 014 – Placement test builder (teachers write the questions, set the scores)
--  Run once in Supabase > SQL Editor (after migration 011 and 013). Safe to run again.
--
--  What changes
--   * The test becomes a FIXED test: every student gets the same number of questions from each level
--     (A1 to C2), then optional reading and listening passages, then an optional writing task.
--   * The level is the highest level the student PASSES. Pass marks (in %) are set per level by the teachers.
--   * Teachers, office staff and admin can create, edit, disable questions and passages (reading text or listening audio).
--   * The 160 questions from migration 011 stay as a starting bank that can be edited.
--   * Answers are stored with the option chosen, so teachers can see which questions are too hard or too easy.
--   * Listening audio is kept in a public Storage bucket called "placement-audio" (max 5 MB per file).
-- =====================================================================

create or replace function public.can_edit_placement()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.staff where user_id = auth.uid() and role in ('admin', 'staff', 'teacher'));
$$;
revoke all on function public.can_edit_placement() from public, anon;
grant execute on function public.can_edit_placement() to authenticated;

-- people halfway through an old-style test would have no question list: close those sessions
delete from public.placement_sessions where status <> 'finished';

-- ---------------------------------------------------------------- passages (reading text or listening audio)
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

-- ---------------------------------------------------------------- questions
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

-- ---------------------------------------------------------------- test composition + pass marks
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

-- ---------------------------------------------------------------- sessions, answers, results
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

-- a question or passage that was already shown to someone cannot be deleted (it would erase their test): disable it instead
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

-- ---------------------------------------------------------------- row level security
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

-- ---------------------------------------------------------------- the test itself (student side)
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

  -- grammar and vocabulary: the same number of questions at every level, easy to hard
  for v_lvl in 0..5 loop
    for r in select id from public.placement_questions
              where language = p_language and active and kind in ('g', 'v') and level = v_lvl
              order by random() limit cfg.per_level loop
      v_pos := v_pos + 1;
      insert into public.placement_session_items (session_id, position, question_id) values (s.id, v_pos, r.id);
    end loop;
  end loop;

  -- reading, then listening: passages spread over the available levels, all their active questions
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

-- records one answer; never tells the student whether it was right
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

-- scores of the questions: per kind, per level, and the level reached (server only)
-- ability = highest level whose pass mark was reached, climbing one level at a time from A1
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

-- stores the final result once per session (server only)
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

-- ---------------------------------------------------------------- staff side: answers of one person + question statistics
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

-- how often each question was answered and answered right (only finished or running tests of that language)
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

-- ---------------------------------------------------------------- listening audio (Supabase Storage)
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

-- ---------------------------------------------------------------- C2 starter questions (the first bank stopped at C1)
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
