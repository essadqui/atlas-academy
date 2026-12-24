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
  id: r.id, title: r.title, track: r.track, level: r.level, teacher: r.teacher, room: r.room, day: r.day,
  start: r.start_min, dur: r.dur_min, cap: r.cap, enrolled: r.enrolled, price: r.price_mad
});
const toRow = (s) => {
  const m = { title: 'title', track: 'track', level: 'level', teacher: 'teacher', room: 'room', day: 'day', start: 'start_min', dur: 'dur_min', cap: 'cap', enrolled: 'enrolled', price: 'price_mad' };
  const row = {};
  Object.keys(s).forEach((k) => { if (m[k]) row[m[k]] = s[k]; });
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
export const savePlacementResult = async (r) =>
  must(await supabase.rpc('save_placement_result', {
    p_full_name: r.name, p_phone: r.phone, p_language: r.language, p_cefr: r.cefr, p_confidence: r.confidence,
    p_grammar: r.grammar, p_vocabulary: r.vocabulary, p_writing: r.writing, p_mcq: r.mcq,
    p_feedback: r.feedback, p_sample: r.sample, p_ai: r.ai
  }));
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
export const addStaff = async (email, role) => must(await supabase.rpc('add_staff', { p_email: email, p_role: role }));
export const removeStaff = async (userId) => must(await supabase.rpc('remove_staff', { p_user: userId }));
export const changePassword = async (password) => {
  const { error } = await supabase.auth.updateUser({ password });
  if (error) throw error;
};
