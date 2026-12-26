import { supabase } from './supabase';

const must = ({ data, error }) => { if (error) throw error; return data; };

/** Classifies a Supabase/Postgres error so the UI can show a translated message */
export function errKind(e) {
  const msg = String(e?.message || '');
  if (e?.code === '23P01') return 'conflict';          // exclusion constraint = double booking
  if (msg.includes('session_full')) return 'full';
  if (msg.includes('already_enrolled')) return 'already';
  if (msg.includes('teacher_has_sessions')) return 'teacherBusy';
  if (msg.includes('user_not_found')) return 'notFound';
  if (msg.includes('cannot_remove_self')) return 'self';
  if (e?.code === '23505') return 'duplicate';
  return 'generic';
}

/* ------------------------------ sessions ------------------------------ */
const fromRow = (r) => ({
  id: r.id, title: r.title, track: r.track, level: r.level, teacher: r.teacher, room: r.room, mode: r.mode || 'in_person', meetingUrl: r.meeting_url || '', day: r.day,
  start: r.start_min, dur: r.dur_min, cap: r.cap, enrolled: r.enrolled, price: r.price_mad
});
const toRow = (s) => {
  const m = { title: 'title', track: 'track', level: 'level', teacher: 'teacher', room: 'room', mode: 'mode', meetingUrl: 'meeting_url', day: 'day', start: 'start_min', dur: 'dur_min', cap: 'cap', enrolled: 'enrolled', price: 'price_mad' };
  const row = {};
  Object.keys(s).forEach((k) => { if (m[k]) row[m[k]] = s[k]; });
  if ('meetingUrl' in s) row.meeting_url = String(s.meetingUrl || '').trim() || null;   // empty = no link
  return row;
};

export const fetchSessions = async () =>
  must(await supabase.from('timetable_sessions').select('*').order('day').order('start_min')).map(fromRow);
export const insertSession = async (s) =>
  fromRow(must(await supabase.from('timetable_sessions').insert(toRow(s)).select().single()));
export const updateSession = async (id, patch) =>
  fromRow(must(await supabase.from('timetable_sessions').update(toRow(patch)).eq('id', id).select().single()));
export const deleteSession = async (id) => {
  const { error } = await supabase.from('timetable_sessions').delete().eq('id', id);
  if (error) throw error;
};

/* ------------------------------ students ------------------------------ */
export const fetchStudents = async () =>
  must(await supabase.from('students_overview').select('*').order('registered_at', { ascending: false }));
export const deleteStudent = async (id) => {
  const { error } = await supabase.from('students').delete().eq('id', id);
  if (error) throw error;
};
export const insertStudent = async (s) => must(await supabase.from('students').insert(s).select().single());
export const updateStudent = async (id, patch) =>
  must(await supabase.from('students').update(patch).eq('id', id).select().single());
export const fetchStudentPayments = async (id) =>
  must(await supabase.from('payments').select('*').eq('student_id', id).order('paid_at', { ascending: false }));
export const paymentsPageData = async () => {
  const [p, s] = await Promise.all([
    supabase.from('payments').select('id,student_id,amount,method,note,paid_at,students(full_name,phone,track)').order('paid_at', { ascending: false }).limit(1000),
    supabase.from('students_overview').select('id,full_name,phone,track,tuition_fee,paid,status').order('full_name')
  ]);
  return { payments: must(p), students: must(s) };
};
export const deletePayment = async (id) => {
  const { error } = await supabase.from('payments').delete().eq('id', id);
  if (error) throw error;
};
export async function reportsData() {
  const since = new Date();
  since.setMonth(since.getMonth() - 12);
  since.setDate(1);
  since.setHours(0, 0, 0, 0);
  const [students, payments, sessions] = await Promise.all([
    supabase.from('students_overview').select('*'),
    supabase.from('payments').select('id,student_id,amount,paid_at,students(language,track)').gte('paid_at', since.toISOString()),
    supabase.from('timetable_sessions').select('track,cap,enrolled')
  ]);
  return { students: must(students), payments: must(payments), sessions: must(sessions) };
}
export const insertPayment = async (p) => must(await supabase.from('payments').insert(p).select().single());

/** Everything the dashboard needs in one parallel round-trip */
export async function dashboardData() {
  const since = new Date();
  since.setMonth(since.getMonth() - 6);
  since.setDate(1);
  since.setHours(0, 0, 0, 0);
  const [students, payments, sessions] = await Promise.all([
    supabase.from('students_overview').select('*').order('registered_at', { ascending: false }),
    supabase.from('payments').select('id,student_id,amount,paid_at').gte('paid_at', since.toISOString()),
    supabase.from('timetable_sessions').select('cap,enrolled')
  ]);
  return { students: must(students), payments: must(payments), sessions: must(sessions) };
}

/* ------------------- public RPCs (placement test) ------------------- */
export const listOpenSessions = async (track) => must(await supabase.rpc('list_open_sessions', { p_track: track }));
/** the test is scored by the database: the browser only ever sees the question text and the answer options */
export const placementStart = async (language) => must(await supabase.rpc('placement_start', { p_language: language }));
export const placementAnswer = async (sessionId, questionId, choice) => must(await supabase.rpc('placement_answer', { p_session: sessionId, p_question: questionId, p_choice: choice }));
/** the server scores the answers, grades the writing with Gemini (key stays on the server) and stores the result */
export async function finishPlacement(payload, timeoutMs = 40000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch('/api/placement-finish', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal: ctrl.signal });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(json.error || 'api_' + res.status), { status: res.status });
    return json;
  } finally { clearTimeout(timer); }
}
export const enrollStudent = async (e) =>
  must(await supabase.rpc('enroll_student', {
    p_full_name: e.name, p_phone: e.phone, p_language: e.language, p_level: e.level,
    p_session_id: e.sessionId ?? null, p_result_id: e.resultId ?? null
  }));

/* ------------------------------ classes ------------------------------ */
export const fetchRoster = async (sessionId) =>
  must(await supabase.from('students_overview').select('*').eq('session_id', sessionId).neq('status', 'inactive').order('full_name'));

/* ------------------------------ teachers ------------------------------ */
const teacherView = (r) => ({ id: r.full_name, name: r.full_name, track: r.track, phone: r.phone, email: r.email, active: r.active, uid: r.id });
export const fetchTeachers = async () => must(await supabase.from('teachers').select('*').order('full_name')).map(teacherView);
export async function teachersPageData() {
  const [t, s] = await Promise.all([
    supabase.from('teachers').select('*').order('full_name'),
    supabase.from('timetable_sessions').select('teacher,dur_min,enrolled')
  ]);
  return { teachers: must(t), sessions: must(s) };
}
export const insertTeacher = async (t) => must(await supabase.from('teachers').insert(t).select().single());
export const updateTeacher = async (id, patch) => must(await supabase.from('teachers').update(patch).eq('id', id).select().single());
export const deleteTeacher = async (id) => {
  const { error } = await supabase.from('teachers').delete().eq('id', id);
  if (error) throw error;
};

/* ------------------------------ settings ------------------------------ */
export const getCenterProfile = async () => (must(await supabase.rpc('get_center_profile')) || [])[0] || null;
export const getCenterSettings = async () => must(await supabase.from('center_settings').select('*').eq('id', 1).single());
export const saveCenterSettings = async (patch) =>
  must(await supabase.from('center_settings').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', 1).select().single());
export const listStaff = async () => must(await supabase.rpc('list_staff'));
export const addStaff = async (email, role, teacherId = null) => must(await supabase.rpc('add_staff', { p_email: email, p_role: role, p_teacher: role === 'teacher' ? teacherId : null }));
export const removeStaff = async (userId) => must(await supabase.rpc('remove_staff', { p_user: userId }));
export const changePassword = async (password) => {
  const { error } = await supabase.auth.updateUser({ password });
  if (error) throw error;
};

/* ------------------------------ weekly exercises ------------------------------ */
export async function exercisesPageData(weekStart) {
  const [sessions, students, exercises] = await Promise.all([
    supabase.from('timetable_sessions').select('id,title,track,level,enrolled'),
    supabase.rpc('exercise_students'),   // office staff: all active students; teacher: only their own classes' students
    supabase.from('exercises').select('*').eq('week_start', weekStart)
  ]);
  const ex = must(exercises);
  const deliveries = ex.length
    ? must(await supabase.from('exercise_deliveries').select('exercise_id,student_id,status,token,opened_at,error,exercise_submissions(submitted_at,graded_at)').in('exercise_id', ex.map((e) => e.id)))
    : [];
  return { sessions: must(sessions), students: must(students), exercises: ex, deliveries };
}
export const insertExercise = async (row) => must(await supabase.from('exercises').insert(row).select().single());
export const updateExercise = async (id, patch) => must(await supabase.from('exercises').update(patch).eq('id', id).select().single());
export const deleteExercise = async (id) => {
  const { error } = await supabase.from('exercises').delete().eq('id', id);
  if (error) throw error;
};
/** Creates the private-link rows (one per student) and returns all deliveries of the exercise */
export async function ensureDeliveries(exerciseId, studentIds) {
  const up = await supabase.from('exercise_deliveries')
    .upsert(studentIds.map((id) => ({ exercise_id: exerciseId, student_id: id })), { onConflict: 'exercise_id,student_id', ignoreDuplicates: true });
  if (up.error) throw up.error;
  return must(await supabase.from('exercise_deliveries').select('*').eq('exercise_id', exerciseId));
}
export const markDeliverySent = async (id) =>
  must(await supabase.from('exercise_deliveries').update({ status: 'sent', sent_at: new Date().toISOString(), wa_message_id: 'manual', error: null }).eq('id', id).select().single());
export const submitExercise = async (token, answers) => must(await supabase.rpc('submit_exercise_by_token', { p_token: token, p_answers: answers }));
export const listSubmissions = async (exerciseId) =>
  must(await supabase.from('exercise_deliveries').select('id,student_id,exercise_submissions(answers,submitted_at,score,feedback,graded_at)').eq('exercise_id', exerciseId));
export const gradeSubmission = async (deliveryId, score, feedback, userId) =>
  must(await supabase.from('exercise_submissions').update({ score, feedback, graded_at: new Date().toISOString(), graded_by: userId || null }).eq('delivery_id', deliveryId).select().single());
export const pendingSubmissions = async () => must(await supabase.rpc('pending_submissions'));
export const getExerciseByToken = async (token) => (must(await supabase.rpc('get_exercise_by_token', { p_token: token })) || [])[0] || null;

async function callExercisesApi(action, payload = {}) {
  const { data } = await supabase.auth.getSession();
  const res = await fetch('/api/exercises', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (data.session?.access_token || '') },
    body: JSON.stringify({ action, ...payload })
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(json.error || 'api_error'), { status: res.status, reason: json.reason, detail: json.detail });
  return json;
}
export const exercisesStatus = () => callExercisesApi('status');
export const generateExercise = (course, weekStart, overwrite = false, topic = '') => callExercisesApi('generate', { course, weekStart, overwrite, topic });
export const sendExercise = (exerciseId) => callExercisesApi('send', { exerciseId });

/* ------------------------------ attendance ------------------------------ */
export const attendanceRoster = async (sessionId, date) => must(await supabase.rpc('attendance_roster', { p_session: sessionId, p_date: date }));
export const saveAttendance = async (sessionId, date, rows) => must(await supabase.rpc('save_attendance', { p_session: sessionId, p_date: date, p_rows: rows }));
export const attendanceOverview = async (sessionId) => must(await supabase.rpc('attendance_overview', { p_session: sessionId, p_limit: 40 }));

/* ------------------------------ MAAMOURA AI assistant ------------------------------ */
export async function assistantAsk(message, conversationId = null) {
  const { data } = await supabase.auth.getSession();
  const res = await fetch('/api/assistant', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (data.session?.access_token || '') },
    body: JSON.stringify({ message, conversationId })
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(json.error || 'api_error'), { status: res.status, reason: json.reason, detail: json.detail, conversationId: json.conversationId });
  return json;
}
export const listConversations = async () => must(await supabase.from('ai_conversations').select('id,title,updated_at').order('updated_at', { ascending: false }).limit(40));
export const getConversation = async (id) => must(await supabase.from('ai_messages').select('id,role,content,sources,created_at').eq('conversation_id', id).order('created_at'));
export const deleteConversation = async (id) => { const { error } = await supabase.from('ai_conversations').delete().eq('id', id); if (error) throw error; };

/* ------------------------------ lesson log ------------------------------ */
export const listLessons = async (sessionId) => must(await supabase.from('lesson_logs').select('id,lesson_date,topic,content,homework').eq('session_id', sessionId).order('lesson_date', { ascending: false }).limit(40));
export const saveLesson = async (sessionId, date, f) => must(await supabase.from('lesson_logs').upsert(
  { session_id: sessionId, lesson_date: date, topic: f.topic, content: f.content || null, homework: f.homework || null },
  { onConflict: 'session_id,lesson_date' }).select('id').single());
export const deleteLesson = async (id) => { const { error } = await supabase.from('lesson_logs').delete().eq('id', id); if (error) throw error; };

/* ------------------------------ exams ------------------------------ */
export const listExams = async (sessionId) => must(await supabase.rpc('exam_overview', { p_session: sessionId }));
export const createExam = async (e) => must(await supabase.from('exams').insert({ session_id: e.session_id, title: e.title, kind: e.kind, exam_date: e.exam_date, max_score: e.max_score }).select('id').single());
export const updateExam = async (id, e) => must(await supabase.from('exams').update({ title: e.title, kind: e.kind, exam_date: e.exam_date, max_score: e.max_score }).eq('id', id).select('id').single());
export const deleteExam = async (id) => { const { error } = await supabase.from('exams').delete().eq('id', id); if (error) throw error; };
export const examRoster = async (examId) => must(await supabase.rpc('exam_roster', { p_exam: examId }));
export const saveExamResults = async (examId, rows) => must(await supabase.rpc('save_exam_results', { p_exam: examId, p_rows: rows }));
