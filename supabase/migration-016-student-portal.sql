-- =====================================================================
-- Migration 016 – Student portal (a student opens their own progress page)
--   * the page's data function is split in two: one core + the staff/teacher gate (same behaviour as 015)
--   * login by phone number + a 6-digit code sent on WhatsApp; the codes are stored hashed, live 10 minutes, 5 tries
--   * everything here is callable only by the server (service_role), never from the browser
-- Run after 015. Safe to run more than once.
-- =====================================================================

create or replace function public._student_progress(p_student uuid, p_mode text, p_teacher text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  st public.students; v_all boolean := p_mode in ('staff', 'self'); v_staff boolean := p_mode = 'staff'; v_self boolean := p_mode = 'self'; v_teacher text := p_teacher; sess public.timetable_sessions;
  j jsonb; v_att jsonb; v_exams jsonb; v_ex jsonb; v_levels jsonb; v_place jsonb; v_pay jsonb;
begin
  select * into st from public.students where id = p_student;
  if not found then raise exception 'not_found'; end if;
  select * into sess from public.timetable_sessions where id = st.session_id;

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
         where b.student_id = p_student and (v_all or bs.teacher = v_teacher)
           and b.class_date >= date_trunc('month', current_date) - interval '5 months'
         group by date_trunc('month', b.class_date)) q), '[]'::jsonb),
    'recent', coalesce((select jsonb_agg(jsonb_build_object('date', r.class_date, 'status', r.status, 'note', r.note) order by r.class_date desc)
        from (select c.class_date, c.status, c.note from public.attendance_records c join public.timetable_sessions cs on cs.id = c.session_id
               where c.student_id = p_student and (v_all or cs.teacher = v_teacher) order by c.class_date desc limit 12) r), '[]'::jsonb))
    into v_att
    from public.attendance_records a join public.timetable_sessions s2 on s2.id = a.session_id
   where a.student_id = p_student and (v_all or s2.teacher = v_teacher);

  -- exams: the student's mark as a percentage next to the class average for the same exam
  select coalesce(jsonb_agg(jsonb_build_object('exam_id', e.id, 'title', e.title, 'kind', e.kind, 'date', e.exam_date, 'max', e.max_score,
           'score', r.score, 'absent', r.absent,
           'pct', case when r.score is not null then round(r.score / e.max_score * 100) end,
           'class_avg_pct', (select round(avg(x.score / e.max_score * 100)) from public.exam_results x where x.exam_id = e.id and x.score is not null))
           order by e.exam_date, e.created_at), '[]'::jsonb)
    into v_exams
    from public.exam_results r join public.exams e on e.id = r.exam_id join public.timetable_sessions es on es.id = e.session_id
   where r.student_id = p_student and (v_all or es.teacher = v_teacher);

  -- weekly exercises sent to the student and what they did with them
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

-- the student's own page: only the server calls this, after checking the signed session
create or replace function public.student_progress_self(p_student uuid)
returns jsonb language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from public.students where id = p_student) then raise exception 'not_found'; end if;
  return public._student_progress(p_student, 'self', null);
end;
$$;
revoke all on function public.student_progress_self(uuid) from public, anon, authenticated;
grant execute on function public.student_progress_self(uuid) to service_role;

-- last 9 digits identify a phone number whatever its format (0612..., +212612..., 00212612...)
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

-- the children (or student) that share this phone number
create or replace function public.students_of_phone(p_key text)
returns table (id uuid, full_name text)
language sql stable security definer set search_path = public as $$
  select s.id, s.full_name from public.students s where public.phone_key(s.phone) = p_key order by s.full_name;
$$;

revoke all on function public.student_otp_create(text, text), public.student_otp_verify(text, text), public.students_of_phone(text) from public, anon, authenticated;
grant execute on function public.student_otp_create(text, text), public.student_otp_verify(text, text), public.students_of_phone(text) to service_role;
