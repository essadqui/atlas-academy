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
  if (msg.includes('in_use') || e?.code === '23503') return 'inUse';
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

/* ------------------------------ marketing ------------------------------ */
const clean = (v) => (typeof v === 'string' ? (v.trim() || null) : v ?? null);
const leadRow = (f) => ({ full_name: String(f.full_name || '').trim(), phone: clean(f.phone), language: f.language || null, level: f.level || null, source: f.source || 'other', status: f.status || 'new', campaign_id: f.campaign_id || null, notes: clean(f.notes), lost_reason: clean(f.lost_reason), next_follow_up: f.next_follow_up || null });
export const listLeads = async () => must(await supabase.from('leads').select('*').order('created_at', { ascending: false }).limit(1000));
export const saveLead = async (id, f) => (id
  ? must(await supabase.from('leads').update(leadRow(f)).eq('id', id).select('id').single())
  : must(await supabase.from('leads').insert(leadRow(f)).select('id').single()));
export const deleteLead = async (id) => { const { error } = await supabase.from('leads').delete().eq('id', id); if (error) throw error; };
export const listLeadNotes = async (leadId) => must(await supabase.from('lead_notes').select('id,kind,note,created_at').eq('lead_id', leadId).order('created_at', { ascending: false }).limit(50));
export const addLeadNote = async (leadId, kind, note) => must(await supabase.from('lead_notes').insert({ lead_id: leadId, kind, note: String(note).trim() }).select('id').single());

const campRow = (f) => ({ name: String(f.name || '').trim(), channel: f.channel, start_date: f.start_date, end_date: f.end_date || null, budget_planned: Number(f.budget_planned) || 0, goal: clean(f.goal), status: f.status || 'planned', notes: clean(f.notes) });
export const listCampaigns = async () => must(await supabase.from('campaigns').select('*').order('start_date', { ascending: false }).limit(300));
export const saveCampaign = async (id, f) => (id
  ? must(await supabase.from('campaigns').update(campRow(f)).eq('id', id).select('id').single())
  : must(await supabase.from('campaigns').insert(campRow(f)).select('id').single()));
export const deleteCampaign = async (id) => { const { error } = await supabase.from('campaigns').delete().eq('id', id); if (error) throw error; };
export const marketingReport = async (from, to) => must(await supabase.rpc('marketing_report', { p_from: from, p_to: to }));

export const listPlans = async () => must(await supabase.from('marketing_plans').select('id,title,period_month,language,content,created_at').order('created_at', { ascending: false }).limit(20));
export const deletePlan = async (id) => { const { error } = await supabase.from('marketing_plans').delete().eq('id', id); if (error) throw error; };
export async function generatePlan(p) {
  const { data } = await supabase.auth.getSession();
  const res = await fetch('/api/marketing-plan', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + (data.session?.access_token || '') },
    body: JSON.stringify(p)
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(json.error || 'api_error'), { status: res.status, reason: json.reason });
  return json;
}

/* ------------------------------ centre management ------------------------------ */
export const financeMonthly = async (n = 12) => must(await supabase.rpc('finance_monthly', { p_months: n }));
export const financeBreakdown = async (from, to) => must(await supabase.rpc('finance_breakdown', { p_from: from, p_to: to }));
export const listExpenses = async (from, to) => must(await supabase.from('expenses').select('*').gte('spent_on', from).lte('spent_on', to).order('spent_on', { ascending: false }).limit(500));
export const saveExpense = async (f) => must(await supabase.from('expenses').insert({ spent_on: f.spent_on, category: f.category, amount: Number(f.amount), description: clean(f.description), campaign_id: f.campaign_id || null }).select('id').single());
export const deleteExpense = async (id) => { const { error } = await supabase.from('expenses').delete().eq('id', id); if (error) throw error; };

export const payrollOverview = async (month) => must(await supabase.rpc('payroll_overview', { p_month: month }));
export const setTeacherRate = async (teacherId, rate) => must(await supabase.from('teacher_rates').upsert({ teacher_id: teacherId, hourly_rate: Number(rate) || 0, updated_at: new Date().toISOString() }, { onConflict: 'teacher_id' }).select('teacher_id').single());
export const payTeacher = async (teacherId, month) => must(await supabase.rpc('pay_teacher', { p_teacher: teacherId, p_month: month }));

const taskRow = (f) => ({ title: String(f.title || '').trim(), details: clean(f.details), owner: clean(f.owner), due_date: f.due_date || null, priority: f.priority || 'normal', status: f.status || 'open' });
export const listTasks = async () => must(await supabase.from('tasks').select('*').order('status', { ascending: false }).order('due_date', { ascending: true, nullsFirst: false }).limit(500));
export const saveTask = async (id, f) => (id
  ? must(await supabase.from('tasks').update(taskRow(f)).eq('id', id).select('id').single())
  : must(await supabase.from('tasks').insert(taskRow(f)).select('id').single()));
export const setTaskStatus = async (id, status) => must(await supabase.from('tasks').update({ status }).eq('id', id).select('id').single());
export const deleteTask = async (id) => { const { error } = await supabase.from('tasks').delete().eq('id', id); if (error) throw error; };

const eqRow = (f) => ({ name: String(f.name || '').trim(), category: f.category || 'other', room: f.room ? Number(f.room) : null, quantity: Math.max(1, Math.floor(Number(f.quantity) || 1)), condition: f.condition || 'good', next_check: f.next_check || null, notes: clean(f.notes) });
export const listEquipment = async () => must(await supabase.from('equipment_items').select('*').order('name').limit(1000));
export const saveEquipment = async (id, f) => (id
  ? must(await supabase.from('equipment_items').update(eqRow(f)).eq('id', id).select('id').single())
  : must(await supabase.from('equipment_items').insert(eqRow(f)).select('id').single()));
export const deleteEquipment = async (id) => { const { error } = await supabase.from('equipment_items').delete().eq('id', id); if (error) throw error; };

/* ------------------------------ placement test results (office staff) ------------------------------ */
export const listPlacementResults = async () => must(await supabase.from('placement_results').select('*').order('created_at', { ascending: false }).limit(500));
export const placementResultDetail = async (id) => must(await supabase.rpc('placement_result_detail', { p_result: id }));

/* ------------------------------ test builder (teachers, office staff, admin) ------------------------------ */
export const AUDIO_BUCKET = 'placement-audio';
/** public link of an uploaded listening clip */
export const placementAudioUrl = (path) => (path ? supabase.storage.from(AUDIO_BUCKET).getPublicUrl(path).data.publicUrl : '');
export const listBankQuestions = async (language) => must(await supabase.from('placement_questions').select('*').eq('language', language).order('level').order('id').limit(2000));
export const listBankPassages = async (language) => must(await supabase.from('placement_passages').select('*').eq('language', language).order('level').order('id').limit(500));
export const questionStats = async (language) => must(await supabase.rpc('placement_question_stats', { p_language: language }));
export async function saveBankQuestion(q) {
  const row = { language: q.language, level: q.level, kind: q.kind, passage_id: q.kind === 'r' || q.kind === 'l' ? q.passage_id : null, prompt: q.prompt, options: q.options, correct: q.correct, points: q.points, active: q.active };
  if (q.id) return must(await supabase.from('placement_questions').update(row).eq('id', q.id).select().single());
  return must(await supabase.from('placement_questions').insert(row).select().single());
}
export const deleteBankQuestion = async (id) => must(await supabase.from('placement_questions').delete().eq('id', id));
export const setQuestionActive = async (id, active) => must(await supabase.from('placement_questions').update({ active }).eq('id', id));
export async function saveBankPassage(p) {
  const row = { language: p.language, kind: p.kind, level: p.level, title: p.title || null, body: p.kind === 'reading' ? p.body : null, audio_path: p.kind === 'listening' ? p.audio_path : null, active: p.active };
  if (p.id) return must(await supabase.from('placement_passages').update(row).eq('id', p.id).select().single());
  return must(await supabase.from('placement_passages').insert(row).select().single());
}
export async function deleteBankPassage(p) {
  must(await supabase.from('placement_passages').delete().eq('id', p.id));
  if (p.audio_path) await supabase.storage.from(AUDIO_BUCKET).remove([p.audio_path]).catch(() => {});   // best effort
}
/** uploads a listening clip; returns the stored file name */
export async function uploadPlacementAudio(file) {
  const ext = ({ 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/mp4': 'm4a', 'audio/x-m4a': 'm4a', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/ogg': 'ogg', 'audio/webm': 'webm' })[file.type] || String(file.name || '').split('.').pop().toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'mp3';
  const name = (crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(36).slice(2)) + '.' + ext;
  const { error } = await supabase.storage.from(AUDIO_BUCKET).upload(name, file, { contentType: file.type || undefined, upsert: false });
  if (error) throw error;
  return name;
}
export const removePlacementAudio = async (path) => { if (path) await supabase.storage.from(AUDIO_BUCKET).remove([path]).catch(() => {}); };
export async function getPlacementSettings(language) {
  const [cfg, th] = await Promise.all([supabase.from('placement_config').select('*').eq('language', language).maybeSingle(), supabase.from('placement_thresholds').select('level,min_pct').eq('language', language).order('level')]);
  return { config: must(cfg), thresholds: must(th) };
}
export async function savePlacementSettings(language, config, thresholds) {
  must(await supabase.from('placement_config').upsert({ language, per_level: config.per_level, reading_passages: config.reading_passages, listening_passages: config.listening_passages, writing_enabled: config.writing_enabled, time_limit_min: config.time_limit_min }));
  must(await supabase.from('placement_thresholds').upsert(thresholds.map((x) => ({ language, level: x.level, min_pct: x.min_pct }))));
}
export const deletePlacementResult = async (id) => must(await supabase.from('placement_results').delete().eq('id', id));

/* ------------------------------ student progression page ------------------------------ */
export const studentProgress = async (id) => must(await supabase.rpc('student_progress', { p_student: id }));

/* ------------------------------ student portal (a student signs in with phone + WhatsApp code) ------------------------------ */
async function studentApi(path, body, token) {
  const res = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) }, body: JSON.stringify(body) });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(json.error || 'api_' + res.status), { status: res.status });
  return json;
}
export const studentLoginStart = (phone) => studentApi('/api/student-login', { phone });
export const studentLoginVerify = (phone, code) => studentApi('/api/student-login', { phone, code });
export const studentMe = (token, studentId) => studentApi('/api/student-me', studentId ? { studentId } : {}, token);
export const studentPasswordLogin = (name, password) => studentApi('/api/student-login', { name, password });
/** staff: creates or resets a student's password and returns it ONCE (only a hash is stored) */
export const setStudentPassword = async (id) => must(await supabase.rpc('student_set_password', { p_student: id }));
export const studentPasswordInfo = async (id) => must(await supabase.rpc('student_password_info', { p_student: id }));
export const classPasswordCounts = async (sessionId) => { const r = must(await supabase.rpc('class_password_counts', { p_session: sessionId })); return r[0] || { total: 0, without_password: 0 }; };
/** staff: passwords for a whole class (null = every student); only_missing keeps the existing ones. The clear text comes back ONCE. */
export const classSetPasswords = async (sessionId, onlyMissing) => must(await supabase.rpc('class_set_passwords', { p_session: sessionId, p_only_missing: onlyMissing }));
export const studentChangePassword = (token, current, next, studentId) => studentApi('/api/student-password', { current, next, ...(studentId ? { studentId } : {}) }, token);
