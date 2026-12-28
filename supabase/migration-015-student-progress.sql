-- =====================================================================
-- Migration 015 – Student progression page
--   * student_level_log: every level a student had, with the date (filled by a trigger)
--   * student_progress(student_id): everything the page shows, in one call
--       admin + office staff: any student, with payments and placement test
--       teachers: only students of their own classes, never payments or placement results
-- Safe to run more than once.
-- =====================================================================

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

-- students that already exist: their current level counts from the day they registered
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
  -- a teacher only sees students of their own classes
  if not v_staff and (sess.id is null or sess.teacher is distinct from v_teacher) then raise exception 'forbidden'; end if;

  -- attendance: totals, by month (last 6) and the latest records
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

  -- exams: the student's mark as a percentage next to the class average for the same exam
  select coalesce(jsonb_agg(jsonb_build_object('exam_id', e.id, 'title', e.title, 'kind', e.kind, 'date', e.exam_date, 'max', e.max_score,
           'score', r.score, 'absent', r.absent,
           'pct', case when r.score is not null then round(r.score / e.max_score * 100) end,
           'class_avg_pct', (select round(avg(x.score / e.max_score * 100)) from public.exam_results x where x.exam_id = e.id and x.score is not null))
           order by e.exam_date, e.created_at), '[]'::jsonb)
    into v_exams
    from public.exam_results r join public.exams e on e.id = r.exam_id join public.timetable_sessions es on es.id = e.session_id
   where r.student_id = p_student and (v_staff or es.teacher = v_teacher);

  -- weekly exercises sent to the student and what they did with them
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
