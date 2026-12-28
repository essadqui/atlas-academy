/* In-memory stand-in for src/lib/db.js (used only by the demo build). */
import { BANK, WPROMPT_DEMO, shuffle } from './placementBank';
const D = 864e5;
const iso = (ago) => new Date(Date.now() - ago * D).toISOString();
const ymd = (ahead) => new Date(Date.now() + ahead * D).toISOString().slice(0, 10);
let seq = 1000;
const uid = () => 'demo-' + ++seq;
const wait = () => new Promise((r) => setTimeout(r, 250));

const listeners = new Set();
export const subscribe = (f) => { listeners.add(f); return () => listeners.delete(f); };
const emit = () => listeners.forEach((f) => f());

export function errKind(e) {
  const m = String(e?.message || '');
  if (e?.code === '23P01') return 'conflict';
  if (m.includes('session_full')) return 'full';
  if (m.includes('already_enrolled')) return 'already';
  if (m.includes('teacher_has_sessions')) return 'teacherBusy';
  if (m.includes('user_not_found')) return 'notFound';
  if (m.includes('cannot_remove_self')) return 'self';
  if (e?.code === '23505') return 'duplicate';
  if (m.includes('in_use') || e?.code === '23503') return 'inUse';
  return 'generic';
}

/* title, track, level, teacher, room, day, start, dur, cap, enrolled, price */
const S = [
  ['German B1', 'German', 'B1', 'Karim Benali', 1, 0, 540, 90, 16, 14, 650], ['French Communication', 'French', 'B1', 'Nadia Fassi', 2, 0, 540, 90, 14, 12, 600],
  ['Web Dev Bootcamp', 'Web Dev', null, 'Youssef Amrani', 5, 0, 840, 180, 20, 18, 900], ['English IELTS', 'English', 'B2', 'Sarah Mitchell', 3, 0, 1080, 90, 12, 12, 700],
  ['Spanish A2', 'Spanish', 'A2', 'Carlos Ruiz', 4, 1, 600, 90, 14, 9, 550], ['German A2', 'German', 'A2', 'Karim Benali', 1, 1, 1080, 90, 16, 11, 600],
  ['French DELF B2', 'French', 'B2', 'Imane Tazi', 2, 1, 1080, 90, 12, 10, 700], ['German B1', 'German', 'B1', 'Karim Benali', 1, 2, 540, 90, 16, 14, 650],
  ['French Communication', 'French', 'B1', 'Nadia Fassi', 2, 2, 540, 90, 14, 12, 600], ['English Business', 'English', 'B2', 'Sarah Mitchell', 3, 2, 660, 90, 12, 8, 750],
  ['Web Dev Bootcamp', 'Web Dev', null, 'Youssef Amrani', 5, 2, 1020, 180, 20, 18, 900], ['Spanish A2', 'Spanish', 'A2', 'Carlos Ruiz', 4, 3, 600, 90, 14, 9, 550],
  ['English IELTS', 'English', 'B2', 'Sarah Mitchell', 3, 3, 1080, 90, 12, 12, 700], ['French DELF B2', 'French', 'B2', 'Imane Tazi', 2, 3, 1080, 90, 12, 10, 700],
  ['Web Dev Lab', 'Web Dev', null, 'Youssef Amrani', 6, 4, 840, 120, 20, 15, 900], ['German A2', 'German', 'A2', 'Karim Benali', 1, 4, 1080, 90, 16, 11, 600],
  ['English Kids', 'English', 'A1', 'Sarah Mitchell', 3, 5, 600, 120, 15, 13, 500], ['German Intensive', 'German', 'B1', 'Karim Benali', 1, 5, 600, 180, 16, 15, 800],
  ['Spanish Conversation', 'Spanish', 'B1', 'Carlos Ruiz', 4, 5, 840, 90, 14, 7, 550]
];
let sessions = S.map((r, i) => ({ id: 's' + i, title: r[0], track: r[1], level: r[2], teacher: r[3], room: r[4], mode: 'in_person', meetingUrl: '', day: r[5], start: r[6], dur: r[7], cap: r[8], enrolled: r[9], price: r[10] }));

let students = [];
let payments = [];
const addStudent = (o) => { const s = { id: uid(), session_id: null, level: null, due_date: null, source: 'staff', status: 'active', registered_at: iso(5), ...o }; students.push(s); return s; };
const addPay = (sid, amount, ago, method = 'cash') => payments.push({ id: uid(), student_id: sid, amount, method, paid_at: iso(ago) });

[
  ['Yasmine El Idrissi', '06 12 34 56 78', 'German', 'B1', 'German B1', 4800, 20, 'staff', 2, 4800, 0],
  ['Omar Benjelloun', '06 61 22 33 44', 'Web Dev', null, 'Web Dev', 9500, 10, 'staff', 3, 4750, 2],
  ['Salma Aït Taleb', '06 70 11 22 33', 'French', 'B1', 'French B1', 3200, 5, 'placement_test', 4, 3200, 1],
  ['Mehdi Raji', '06 55 44 33 22', 'English', 'B2', 'English B2', 5400, -6, 'staff', 16, 0, 3],
  ['Khadija Bouhssini', '06 18 29 38 47', 'German', 'B1', 'German B1', 4800, -2, 'staff', 18, 2400, 0],
  ['Anas Lamrani', '06 99 88 77 66', 'Web Dev', null, 'Web Dev', 9500, 25, 'staff', 6, 9500, 2],
  ['Imane Zahraoui', '06 41 52 63 74', 'Spanish', 'A2', 'Spanish A2', 3600, 9, 'placement_test', 1, 0, 4]
].forEach(([full_name, phone, language, level, track, fee, due, source, ago, paid, sess]) => {
  const s = addStudent({ full_name, phone, language, level, track, tuition_fee: fee, due_date: ymd(due), source, registered_at: iso(ago), status: paid ? 'active' : 'pending', session_id: 's' + sess });
  if (paid) addPay(s.id, paid, ago);
});

let seed = 42;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const NAMES = ['Hamza Ouazzani', 'Lina Berrada', 'Reda Chraibi', 'Meryem Alaoui', 'Ayoub Kettani', 'Sofia Benkirane', 'Zakaria Mouline', 'Nour El Fassi'];
const LANGS = ['German', 'French', 'English', 'Spanish', 'Web Dev'];
const FEES = [3600, 4800, 5400, 3200, 9500];
for (let m = 1; m <= 5; m++) {
  for (let k = 0; k < 6; k++) {
    const i = Math.floor(rnd() * 5);
    const now = new Date();
    const due = new Date(now.getFullYear(), now.getMonth() - m, 12);
    const ago = (Date.now() - due.getTime()) / D;
    const paid = rnd() < 0.82 ? FEES[i] : rnd() < 0.5 ? FEES[i] / 2 : 0;
    const s = addStudent({ full_name: NAMES[(m * 6 + k) % 8], phone: '06 10 00 0' + m + k + '0', language: LANGS[i], level: i < 4 ? 'B1' : null, track: LANGS[i] + (i < 4 ? ' B1' : ''), tuition_fee: FEES[i], due_date: due.toISOString().slice(0, 10), registered_at: iso(ago + 20) });
    if (paid) addPay(s.id, paid, ago + 3);
  }
}

const view = (s) => {
  const paid = payments.filter((p) => p.student_id === s.id).reduce((a, p) => a + p.amount, 0);
  const late = s.due_date && s.due_date < ymd(0);
  const ps = s.tuition_fee <= 0 || paid >= s.tuition_fee ? 'Paid' : paid > 0 && !late ? 'Partial' : paid > 0 || late ? 'Overdue' : 'Pending';
  return { ...s, paid, payment_status: ps };
};

/* ---- same API as src/lib/db.js ---- */
export const dashboardData = async () => {
  await wait();
  return {
    students: students.map(view).sort((a, b) => b.registered_at.localeCompare(a.registered_at)),
    payments: payments.map(({ id, student_id, amount, paid_at }) => ({ id, student_id, amount, paid_at })),
    sessions: sessions.map(({ cap, enrolled }) => ({ cap, enrolled }))
  };
};
export const fetchSessions = async () => { await wait(); return sessions.map((s) => ({ ...s })); };
export const insertSession = async (s) => {
  await wait();
  if (sessions.some((x) => x.day === s.day && x.start < s.start + s.dur && s.start < x.start + x.dur && ((s.room != null && x.room === s.room) || x.teacher === s.teacher))) throw Object.assign(new Error('conflict'), { code: '23P01' });
  const row = { id: uid(), ...s };
  sessions.push(row);
  emit();
  return row;
};
export const updateSession = async (id, patch) => { await wait(); sessions = sessions.map((s) => (s.id === id ? { ...s, ...patch } : s)); emit(); };
export const deleteSession = async (id) => { await wait(); sessions = sessions.filter((s) => s.id !== id); emit(); };
export const fetchStudents = async () => { await wait(); return students.map(view).sort((a, b) => b.registered_at.localeCompare(a.registered_at)); };
export const deleteStudent = async (id) => {
  await wait();
  const s = students.find((x) => x.id === id);
  if (s?.session_id && s.status !== 'inactive') sessions = sessions.map((x) => (x.id === s.session_id ? { ...x, enrolled: Math.max(0, x.enrolled - 1) } : x));
  students = students.filter((x) => x.id !== id);
  payments = payments.filter((p) => p.student_id !== id);
  emit();
};
export const insertStudent = async (s) => { await wait(); const r = addStudent({ ...s, registered_at: new Date().toISOString() }); emit(); return r; };
export const updateStudent = async (id, patch) => {
  await wait();
  const old = students.find((s) => s.id === id);
  const nw = { ...old, ...patch };
  const holds = (s) => s.session_id && s.status !== 'inactive';
  if (old.session_id !== nw.session_id || Boolean(holds(old)) !== Boolean(holds(nw))) {
    if (holds(old)) sessions = sessions.map((x) => (x.id === old.session_id ? { ...x, enrolled: Math.max(0, x.enrolled - 1) } : x));
    if (holds(nw)) {
      const t = sessions.find((x) => x.id === nw.session_id);
      if (t && t.enrolled >= t.cap) throw new Error('session_full');
      sessions = sessions.map((x) => (x.id === nw.session_id ? { ...x, enrolled: x.enrolled + 1 } : x));
    }
  }
  students = students.map((s) => (s.id === id ? nw : s));
  emit();
};
export const fetchStudentPayments = async (id) => payments.filter((p) => p.student_id === id).sort((a, b) => b.paid_at.localeCompare(a.paid_at));
export const paymentsPageData = async () => {
  await wait();
  return {
    payments: payments.map((p) => { const s = students.find((x) => x.id === p.student_id); return { ...p, students: s ? { full_name: s.full_name, phone: s.phone, track: s.track } : null }; }).sort((a, b) => b.paid_at.localeCompare(a.paid_at)),
    students: students.map(view).map(({ id, full_name, phone, track, tuition_fee, paid, status }) => ({ id, full_name, phone, track, tuition_fee, paid, status })).sort((a, b) => a.full_name.localeCompare(b.full_name))
  };
};
export const deletePayment = async (id) => { await wait(); payments = payments.filter((p) => p.id !== id); emit(); };
export const reportsData = async () => {
  await wait();
  return {
    students: students.map(view),
    payments: payments.map((p) => { const s = students.find((x) => x.id === p.student_id); return { id: p.id, student_id: p.student_id, amount: p.amount, paid_at: p.paid_at, students: s ? { language: s.language, track: s.track } : null }; }),
    sessions: sessions.map(({ track, cap, enrolled }) => ({ track, cap, enrolled }))
  };
};
export const insertPayment = async (p) => {
  await wait();
  payments.push({ id: uid(), paid_at: new Date().toISOString(), ...p });
  students = students.map((s) => (s.id === p.student_id && s.status === 'pending' ? { ...s, status: 'active' } : s));
  emit();
};
export const listOpenSessions = async (track) => {
  await wait();
  return sessions.filter((s) => s.track === track && s.enrolled < s.cap).map((s) => ({ id: s.id, title: s.title, track: s.track, level: s.level, day: s.day, start_min: s.start, dur_min: s.dur, seats_left: s.cap - s.enrolled, price_mad: s.price }));
};

/* demo placement test: small local bank, same shapes as the real server functions */
const LVL_NAMES = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
let bankQ = []; let bankP = []; let bankSeq = 1000;
Object.keys(BANK).forEach((code) => {
  BANK[code].forEach((q) => bankQ.push({ id: ++bankSeq, language: code, level: q[0], kind: q[1], passage_id: null, prompt: q[2], options: q[3], correct: q[4], points: 1, active: true }));
  const pr = WPROMPT_DEMO[code];
  const pid = ++bankSeq;
  bankP.push({ id: pid, language: code, kind: 'reading', level: pr.level, title: null, body: pr.text, audio_path: null, active: true });
  pr.qs.forEach((rq) => bankQ.push({ id: ++bankSeq, language: code, level: pr.level, kind: 'r', passage_id: pid, prompt: rq[0], options: rq[1], correct: rq[2], points: 1, active: true }));
});
let placeCfg = {}; let placeTh = {};
const cfgOf = (l) => (placeCfg[l] = placeCfg[l] || { language: l, per_level: 2, reading_passages: 1, listening_passages: 0, writing_enabled: true, time_limit_min: 20 });
const thOf = (l) => (placeTh[l] = placeTh[l] || [0, 60, 60, 60, 65, 70].map((m, i) => ({ level: i, min_pct: m })));
const demoTests = new Map();
const demoQ = (t, pos) => {
  const q = t.items[pos]; t.cur = q;
  const passage = q.kind === 'r' ? bankP.find((x) => x.id === q.passage_id) : null;
  const audio = q.kind === 'l' ? (bankP.find((x) => x.id === q.passage_id) || {}).audio_path : null;
  return { id: q.id, kind: q.kind, prompt: q.prompt, passage: passage ? passage.body : null, audio, position: pos, total: t.items.length, options: shuffle(q.options.map((x, k) => ({ i: k, t: x }))) };
};
export const placementStart = async (language) => {
  await wait();
  const cfg = cfgOf(language); const pool = bankQ.filter((q) => q.language === language && q.active);
  const items = [];
  for (let l = 0; l < 6; l++) items.push(...shuffle(pool.filter((q) => q.level === l && (q.kind === 'g' || q.kind === 'v'))).slice(0, cfg.per_level));
  const pass = (kind, n) => shuffle(bankP.filter((x) => x.language === language && x.kind === kind && x.active && pool.some((q) => q.passage_id === x.id))).slice(0, n).forEach((ps) => items.push(...pool.filter((q) => q.passage_id === ps.id)));
  pass('reading', cfg.reading_passages); pass('listening', cfg.listening_passages);
  if (!items.length) throw new Error('no_questions');
  const id = uid(); const t = { code: language, items, step: 0, answers: [], writing: cfg.writing_enabled }; demoTests.set(id, t);
  return { session: id, question: demoQ(t, 0), total: items.length, writing: cfg.writing_enabled, minutes: cfg.time_limit_min };
};
export const placementAnswer = async (sessionId, questionId, choice) => {
  await wait();
  const t = demoTests.get(sessionId); if (!t || t.cur.id !== questionId) throw new Error('wrong_question');
  t.answers.push({ lvl: t.cur.level, kind: t.cur.kind, points: t.cur.points, ok: choice === t.cur.correct }); t.step++;
  if (t.step >= t.items.length) return { done: true };
  return { done: false, question: demoQ(t, t.step) };
};
export const finishPlacement = async ({ sessionId, text }) => {
  await wait();
  const t = demoTests.get(sessionId); if (!t) throw new Error('session_not_found');
  const share = (a) => { const tot = a.reduce((n, x) => n + x.points, 0); return tot ? Math.round(a.filter((x) => x.ok).reduce((n, x) => n + x.points, 0) / tot * 100) : null; };
  const kindPct = (k) => share(t.answers.filter((x) => x.kind === k));
  const th = thOf(t.code); let ability = 0; const levelScores = {};
  for (let l = 0; l < 6; l++) { const a = t.answers.filter((x) => x.lvl === l); levelScores[l] = share(a); }
  for (let l = 0; l < 6; l++) { const v = levelScores[l]; if (v == null || v < th[l].min_pct) break; ability = l; }
  const words = String(text || '').trim() ? String(text).trim().split(/\s+/).length : 0;
  const writing = t.writing ? Math.min(100, Math.round(words / 35 * 100)) : null;
  return { resultId: uid(), cefrLevel: LVL_NAMES[ability], levelIndex: ability, confidence: 70, grammar: kindPct('g'), vocabulary: kindPct('v'), reading: kindPct('r'), listening: kindPct('l'), writing, mcq: share(t.answers) || 0, levelScores, writingEnabled: t.writing, feedback: null, ai: false };
};
export const enrollStudent = async (e) => {
  await wait();
  if (!/^\+?[0-9 ()-]{8,20}$/.test(e.phone)) throw new Error('invalid_phone');
  const s = e.sessionId ? sessions.find((x) => x.id === e.sessionId) : null;
  if (s) {
    if (students.some((x) => x.phone === e.phone && x.session_id === s.id)) throw new Error('already_enrolled');
    if (s.enrolled >= s.cap) throw new Error('session_full');
    sessions = sessions.map((x) => (x.id === s.id ? { ...x, enrolled: x.enrolled + 1 } : x));
  }
  const r = addStudent({ full_name: e.name, phone: e.phone, language: e.language, level: e.level, track: e.language + ' ' + e.level, session_id: s ? s.id : null, status: 'pending', tuition_fee: s ? s.price * 3 : 0, due_date: ymd(14), source: 'placement_test', registered_at: new Date().toISOString() });
  emit();
  return r.id;
};

/* ------------------------------ classes ------------------------------ */
export const fetchRoster = async (sessionId) => { await wait(); return students.filter((s) => s.session_id === sessionId && s.status !== 'inactive').map(view).sort((a, b) => a.full_name.localeCompare(b.full_name)); };

/* ------------------------------ teachers ------------------------------ */
let teachers = ['Karim Benali|German', 'Nadia Fassi|French', 'Imane Tazi|French', 'Sarah Mitchell|English', 'Carlos Ruiz|Spanish', 'Youssef Amrani|Web Dev']
  .map((x, i) => { const [full_name, track] = x.split('|'); return { id: 't' + i, full_name, track, phone: null, email: null, active: true }; });
const teacherView = (r) => ({ id: r.full_name, name: r.full_name, track: r.track, phone: r.phone, email: r.email, active: r.active, uid: r.id });
export const fetchTeachers = async () => teachers.map(teacherView).sort((a, b) => a.name.localeCompare(b.name));
export const teachersPageData = async () => { await wait(); return { teachers: [...teachers].sort((a, b) => a.full_name.localeCompare(b.full_name)), sessions: sessions.map((s) => ({ teacher: s.teacher, dur_min: s.dur, enrolled: s.enrolled })) }; };
export const insertTeacher = async (t) => {
  await wait();
  if (teachers.some((x) => x.full_name === t.full_name)) throw Object.assign(new Error('duplicate'), { code: '23505' });
  const row = { id: uid(), active: true, phone: null, email: null, ...t };
  teachers.push(row); emit(); return row;
};
export const updateTeacher = async (id, patch) => {
  await wait();
  const old = teachers.find((x) => x.id === id);
  if (patch.full_name && patch.full_name !== old.full_name) {
    if (teachers.some((x) => x.full_name === patch.full_name)) throw Object.assign(new Error('duplicate'), { code: '23505' });
    sessions = sessions.map((s) => (s.teacher === old.full_name ? { ...s, teacher: patch.full_name } : s));
  }
  teachers = teachers.map((x) => (x.id === id ? { ...x, ...patch } : x)); emit();
};
export const deleteTeacher = async (id) => {
  await wait();
  const old = teachers.find((x) => x.id === id);
  if (sessions.some((s) => s.teacher === old.full_name)) throw new Error('teacher_has_sessions');
  teachers = teachers.filter((x) => x.id !== id); emit();
};

/* ------------------------------ settings ------------------------------ */
let center = { name: 'Maamoura Language Centre', city: 'Kenitra', phone: '+212 5 24 00 00 00', email: 'contact@maamoura.ma', address: 'Guéliz, Marrakech' };
let staffList = [{ user_id: 'demo-user', email: 'demo@maamoura.ma', role: 'admin', created_at: iso(30) }];
export const getCenterProfile = async () => ({ name: center.name, city: center.city, logo: center.logo || null });
export const getCenterSettings = async () => { await wait(); return { ...center }; };
export const saveCenterSettings = async (patch) => { await wait(); center = { ...center, ...patch }; emit(); return center; };
export const listStaff = async () => { await wait(); return staffList.map((s) => ({ ...s })); };
export const addStaff = async (email, role, teacherId = null) => {
  await wait();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.startsWith('ghost')) throw new Error('user_not_found');
  staffList = [...staffList.filter((s) => s.email !== email), { user_id: uid(), email, role, created_at: new Date().toISOString() }]; emit();
};
export const removeStaff = async (id) => { await wait(); if (id === 'demo-user') throw new Error('cannot_remove_self'); staffList = staffList.filter((s) => s.user_id !== id); emit(); };
export const changePassword = async () => { await wait(); };

/* ------------------------------ weekly exercises ------------------------------ */
let exercises = [];
let deliveries = [];
let submissions = [];   // { delivery_id, answers, submitted_at, score, feedback, graded_at }
const subOf = (id) => { const s = submissions.find((x) => x.delivery_id === id); return s ? { ...s } : null; };
const hex = () => Array.from({ length: 36 }, () => '0123456789abcdef'[Math.floor(Math.random() * 16)]).join('');
const courseOfEx = (e) => sessions.filter((s) => s.track === e.track && (s.level || null) === (e.level || null) && s.title === e.course_title).map((s) => s.id);
const studentsOfEx = (e) => { const ids = courseOfEx(e); return students.filter((s) => ids.includes(s.session_id) && s.status !== 'inactive'); };
const demoContent = (c) => ({
  title: c.courseTitle + ' – weekly practice',
  body: '1. Fill in the blank: She ___ to school every day.\n\n2. Choose the right option: a) goes  b) go  c) going\n\n3. Translate into the target language: "I like learning languages."\n\n4. Short reading: Maya wakes up early. She drinks coffee and reads the news. Question: What does Maya read?\n\n5. Short writing: describe your week in 3-5 sentences.\n\n(Demo content – the live app asks Gemini for a real exercise at your students\' level.)',
  answer_key: '1. goes\n2. a\n3. free\n4. the news\n5. free'
});
export const exercisesStatus = async () => ({ whatsapp: true, gemini: true, cron: true });
export const exercisesPageData = async (weekStart) => {
  await wait();
  const ex = exercises.filter((e) => e.week_start === weekStart);
  return {
    sessions: sessions.map(({ id, title, track, level, enrolled }) => ({ id, title, track, level, enrolled })),
    students: students.filter((s) => s.session_id && s.status !== 'inactive').map(({ id, full_name, phone, session_id, status }) => ({ id, full_name, phone, session_id, status })),
    exercises: ex.map((e) => ({ ...e })),
    deliveries: deliveries.filter((d) => ex.some((e) => e.id === d.exercise_id)).map((d) => ({ ...d, exercise_submissions: subOf(d.id) }))
  };
};
export const generateExercise = async (course, weekStart, overwrite = false, topic = '') => {
  await wait();
  const c = demoContent(course);
  if (topic) c.title = course.courseTitle + ' – ' + topic;
  const existing = exercises.find((e) => e.week_start === weekStart && e.course_title === course.courseTitle && e.track === course.track && (e.level || null) === (course.level || null));
  if (existing && existing.status !== 'draft') throw new Error('exists');
  if (existing) { if (overwrite) Object.assign(existing, { title: c.title + ' (v2)', body: c.body, answer_key: c.answer_key, generated_by: 'ai' }); emit(); return { exercise: { ...existing } }; }
  const row = { id: uid(), week_start: weekStart, course_title: course.courseTitle, track: course.track, level: course.level || null, title: c.title, body: c.body, answer_key: c.answer_key, status: 'draft', generated_by: 'ai', approved_at: null, sent_at: null };
  exercises.push(row); emit(); return { exercise: { ...row } };
};
export const insertExercise = async (row) => { await wait(); const e = { id: uid(), answer_key: '', approved_at: null, sent_at: null, generated_by: 'teacher', status: 'draft', ...row }; exercises.push(e); emit(); return { ...e }; };
export const updateExercise = async (id, patch) => { await wait(); exercises = exercises.map((e) => (e.id === id ? { ...e, ...patch } : e)); emit(); return { ...exercises.find((e) => e.id === id) }; };
export const deleteExercise = async (id) => { await wait(); exercises = exercises.filter((e) => e.id !== id); deliveries = deliveries.filter((d) => d.exercise_id !== id); emit(); };
export const ensureDeliveries = async (exerciseId, studentIds) => {
  studentIds.forEach((sid) => { if (!deliveries.some((d) => d.exercise_id === exerciseId && d.student_id === sid)) deliveries.push({ id: uid(), exercise_id: exerciseId, student_id: sid, token: hex(), status: 'pending', attempts: 0, error: null, opened_at: null }); });
  return deliveries.filter((d) => d.exercise_id === exerciseId).map((d) => ({ ...d }));
};
export const markDeliverySent = async (id) => { deliveries = deliveries.map((d) => (d.id === id ? { ...d, status: 'sent', wa_message_id: 'manual' } : d)); emit(); };
export const sendExercise = async (exerciseId) => {
  await wait();
  const e = exercises.find((x) => x.id === exerciseId);
  if (!e || e.status === 'draft') throw new Error('not_approved');
  const studs = studentsOfEx(e);
  await ensureDeliveries(exerciseId, studs.map((s) => s.id));
  let sent = 0;
  deliveries = deliveries.map((d) => { if (d.exercise_id === exerciseId && d.status !== 'sent') { sent++; return { ...d, status: 'sent', attempts: d.attempts + 1, error: null }; } return d; });
  e.status = 'sent'; e.sent_at = new Date().toISOString(); emit();
  return { total: studs.length, sent, failed: 0, alreadySent: studs.length - sent };
};
export const submitExercise = async (token, answers) => {
  await wait();
  const d = deliveries.find((x) => x.token === token);
  const e = d && exercises.find((x) => x.id === d.exercise_id && x.status !== 'draft');
  if (!e) return 'notfound';
  if (!Array.isArray(answers) || !answers.length || answers.length > 40 || answers.some((a) => typeof a !== 'string' || a.length > 3000) || !answers.some((a) => a.trim())) return 'invalid';
  const old = submissions.find((x) => x.delivery_id === d.id);
  if (old?.graded_at) return 'graded';
  if (old) Object.assign(old, { answers, submitted_at: new Date().toISOString() });
  else submissions.push({ delivery_id: d.id, answers, submitted_at: new Date().toISOString(), score: null, feedback: null, graded_at: null });
  emit(); return 'ok';
};
export const listSubmissions = async (exerciseId) => { await wait(); return deliveries.filter((d) => d.exercise_id === exerciseId).map((d) => ({ id: d.id, student_id: d.student_id, exercise_submissions: subOf(d.id) })); };
export const gradeSubmission = async (deliveryId, score, feedback) => {
  await wait();
  const s = submissions.find((x) => x.delivery_id === deliveryId);
  if (!s) throw new Error('not_found');
  Object.assign(s, { score, feedback, graded_at: new Date().toISOString() }); emit(); return { ...s };
};
export const pendingSubmissions = async () => {
  await wait();
  return submissions.filter((x) => !x.graded_at).map((x) => {
    const d = deliveries.find((y) => y.id === x.delivery_id); const e = d && exercises.find((y) => y.id === d.exercise_id); const s = d && students.find((y) => y.id === d.student_id);
    return e && s ? { delivery_id: x.delivery_id, exercise_id: e.id, student_name: s.full_name, course_title: e.course_title, exercise_title: e.title, submitted_at: x.submitted_at } : null;
  }).filter(Boolean).sort((a, b) => b.submitted_at.localeCompare(a.submitted_at));
};
export const getExerciseByToken = async (token) => {
  await wait();
  const d = deliveries.find((x) => x.token === token);
  const e = d && exercises.find((x) => x.id === d.exercise_id && x.status !== 'draft');
  if (!e) return null;
  const s = students.find((x) => x.id === d.student_id);
  deliveries = deliveries.map((x) => (x.id === d.id ? { ...x, opened_at: x.opened_at || new Date().toISOString() } : x));
  return { title: e.title, body: e.body, course_title: e.course_title, track: e.track, level: e.level, week_start: e.week_start, student_name: s ? s.full_name.split(' ')[0] : '', submission: subOf(d.id) };
};

/* ------------------------------ attendance ------------------------------ */
let attendance = [];   // { session_id, student_id, class_date, status, note }
const todayISO = () => new Date().toISOString().slice(0, 10);
export const attendanceRoster = async (sessionId, date) => {
  await wait();
  return students.filter((s) => s.session_id === sessionId && s.status !== 'inactive').sort((a, b) => a.full_name.localeCompare(b.full_name))
    .map((s) => { const a = attendance.find((x) => x.session_id === sessionId && x.student_id === s.id && x.class_date === date); return { student_id: s.id, full_name: s.full_name, status: a?.status || null, note: a?.note || null }; });
};
export const saveAttendance = async (sessionId, date, rows) => {
  await wait();
  const ses = sessions.find((s) => s.id === sessionId);
  if (!ses) throw new Error('class_not_found');
  if (date > todayISO()) throw new Error('future_date');
  if ((new Date(date + 'T12:00:00').getDay() + 6) % 7 !== ses.day) throw new Error('wrong_weekday');
  let n = 0;
  rows.forEach((r) => {
    attendance = attendance.filter((x) => !(x.session_id === sessionId && x.student_id === r.student_id && x.class_date === date));
    if (r.status) { attendance.push({ session_id: sessionId, student_id: r.student_id, class_date: date, status: r.status, note: r.note || null }); n++; }
  });
  emit(); return n;
};
export const attendanceOverview = async (sessionId) => {
  await wait();
  const dates = [...new Set(attendance.filter((a) => a.session_id === sessionId).map((a) => a.class_date))].sort().reverse();
  return dates.map((d) => { const r = attendance.filter((a) => a.session_id === sessionId && a.class_date === d); return { class_date: d, present: r.filter((x) => x.status === 'present').length, absent: r.filter((x) => x.status === 'absent').length, late: r.filter((x) => x.status === 'late').length }; });
};

/* ------------------------------ MAAMOURA AI assistant (demo) ------------------------------ */
let convs = []; let convMsgs = {};
export async function assistantAsk(message, conversationId = null) {
  await new Promise((r) => setTimeout(r, 700));
  let id = conversationId;
  if (!id) { id = 'c' + (convs.length + 1); convs.unshift({ id, title: message.slice(0, 80), updated_at: new Date().toISOString() }); convMsgs[id] = []; }
  const unpaid = students.filter((s) => s.status !== 'inactive' && Number(s.tuition_fee) > 0).length;
  const reply = 'This is the demo version, so I answer from sample data only. In the live app MAAMOURA AI reads your real students, payments, attendance and classes.\n\n- Students with a fee in this demo: **' + unpaid + '**';
  const sources = [{ tool: 'find_students', label: 'Students', rows: students.length, args: {} }];
  convMsgs[id].push({ id: 'u' + Date.now(), role: 'user', content: message, sources: [], created_at: new Date().toISOString() }, { id: 'a' + Date.now(), role: 'assistant', content: reply, sources, created_at: new Date().toISOString() });
  convs = convs.map((c) => (c.id === id ? { ...c, updated_at: new Date().toISOString() } : c));
  emit();
  return { conversationId: id, title: message.slice(0, 80), reply, sources };
}
export const listConversations = async () => { await wait(); return convs.map((c) => ({ ...c })); };
export const getConversation = async (id) => { await wait(); return (convMsgs[id] || []).map((m) => ({ ...m })); };
export const deleteConversation = async (id) => { await wait(); convs = convs.filter((c) => c.id !== id); delete convMsgs[id]; emit(); };

/* ------------------------------ lesson log (demo) ------------------------------ */
let lessons = [];
export const listLessons = async (sessionId) => { await wait(); return lessons.filter((l) => l.session_id === sessionId).sort((a, b) => b.lesson_date.localeCompare(a.lesson_date)).map((l) => ({ ...l })); };
export const saveLesson = async (sessionId, date, f) => {
  await wait();
  const ses = sessions.find((s) => s.id === sessionId);
  if (!ses) throw new Error('class_not_found');
  if (date > todayISO()) throw new Error('future_date');
  if ((new Date(date + 'T12:00:00').getDay() + 6) % 7 !== ses.day) throw new Error('wrong_weekday');
  const row = { id: 'l' + Date.now(), session_id: sessionId, lesson_date: date, topic: f.topic, content: f.content || null, homework: f.homework || null };
  lessons = [...lessons.filter((l) => !(l.session_id === sessionId && l.lesson_date === date)), row];
  emit(); return { id: row.id };
};
export const deleteLesson = async (id) => { await wait(); lessons = lessons.filter((l) => l.id !== id); emit(); };

/* ------------------------------ exams (demo) ------------------------------ */
let exams = []; let examResults = [];   // results: { exam_id, student_id, score, absent, note }
const examRow = (e) => { const r = examResults.filter((x) => x.exam_id === e.id); const sc = r.filter((x) => !x.absent && x.score != null); const ses = sessions.find((s) => s.id === e.session_id);
  return { ...e, session_title: ses?.title || '', entered: r.length, absent: r.filter((x) => x.absent).length, average: sc.length ? Math.round(sc.reduce((p, c) => p + Number(c.score), 0) / sc.length * 100) / 100 : null }; };
export const listExams = async (sessionId) => { await wait(); return exams.filter((e) => e.session_id === sessionId).sort((a, b) => b.exam_date.localeCompare(a.exam_date)).map(examRow); };
export const createExam = async (e) => { await wait(); const row = { id: 'x' + Date.now(), session_id: e.session_id, title: e.title, kind: e.kind, exam_date: e.exam_date, max_score: Number(e.max_score) }; exams.push(row); emit(); return { id: row.id }; };
export const updateExam = async (id, e) => {
  await wait();
  if (examResults.some((r) => r.exam_id === id && r.score != null && Number(r.score) > Number(e.max_score))) throw new Error('score_too_high');
  exams = exams.map((x) => (x.id === id ? { ...x, title: e.title, kind: e.kind, exam_date: e.exam_date, max_score: Number(e.max_score) } : x)); emit(); return { id };
};
export const deleteExam = async (id) => { await wait(); exams = exams.filter((x) => x.id !== id); examResults = examResults.filter((r) => r.exam_id !== id); emit(); };
export const examRoster = async (examId) => {
  await wait();
  const e = exams.find((x) => x.id === examId); if (!e) return [];
  return students.filter((s) => s.session_id === e.session_id && s.status !== 'inactive').sort((a, b) => a.full_name.localeCompare(b.full_name))
    .map((s) => { const r = examResults.find((x) => x.exam_id === examId && x.student_id === s.id); return { student_id: s.id, full_name: s.full_name, score: r?.score ?? null, absent: Boolean(r?.absent), note: r?.note || null }; });
};
export const saveExamResults = async (examId, rows) => {
  await wait();
  const e = exams.find((x) => x.id === examId); if (!e) throw new Error('exam_not_found');
  let n = 0; const next = [];
  rows.forEach((r) => {
    const raw = String(r.score ?? '').trim();
    if (raw && !/^[0-9]+([.,][0-9]{1,2})?$/.test(raw)) throw new Error('invalid_score');
    const score = raw && !r.absent ? Number(raw.replace(',', '.')) : null;
    if (score != null && score > e.max_score) throw new Error('score_too_high');
    if (score != null || r.absent) { next.push({ exam_id: examId, student_id: r.student_id, score, absent: Boolean(r.absent), note: r.note || null }); n++; }
  });
  examResults = [...examResults.filter((x) => x.exam_id !== examId || !rows.some((r) => r.student_id === x.student_id)), ...next];
  emit(); return n;
};

/* ------------------------------ marketing + centre management (demo) ------------------------------ */
const mdate = (ago) => new Date(Date.now() - ago * D).toISOString();
let campaigns = [
  { id: 'c1', name: 'Back-to-school Instagram', channel: 'instagram', start_date: ymd(-40), end_date: ymd(-10), budget_planned: 1500, goal: '15 new students', status: 'done', notes: null },
  { id: 'c2', name: 'Flyers near the university', channel: 'flyers', start_date: ymd(-20), end_date: null, budget_planned: 600, goal: null, status: 'running', notes: null }
];
let leads = [
  ['Hajar Ouazzani', '06 22 33 44 55', 'English', 'B1', 'instagram', 'enrolled', 'c1', 30, null], ['Reda Tahiri', '06 77 66 55 44', 'German', 'A2', 'instagram', 'contacted', 'c1', 12, -3],
  ['Sanaa Berrada', null, 'French', 'B1', 'facebook', 'new', null, 3, 0], ['Ilyas Chraibi', '06 11 22 33 99', 'Spanish', 'A1', 'flyers', 'trial', 'c2', 8, 2],
  ['Lina Moussaoui', '06 88 99 00 11', 'English', 'A2', 'walk_in', 'lost', null, 25, null], ['Adam Kettani', '06 33 44 55 66', 'Web Dev', null, 'referral', 'enrolled', null, 18, null]
].map((r, i) => ({ id: 'l' + i, full_name: r[0], phone: r[1], language: r[2], level: r[3], source: r[4], status: r[5], campaign_id: r[6], student_id: null, notes: null, lost_reason: r[5] === 'lost' ? 'Too expensive' : null, next_follow_up: r[8] == null ? null : ymd(r[8]), enrolled_at: r[5] === 'enrolled' ? mdate(r[7] - 5) : null, created_at: mdate(r[7]), updated_at: mdate(1) }));
let leadNotes = [{ id: 'n1', lead_id: 'l1', kind: 'call', note: 'Called, wants to see the timetable first.', created_at: mdate(4) }];
const pk = (p) => String(p || '').replace(/\D/g, '').slice(-9);

export const listLeads = async () => { await wait(); return leads.map((l) => ({ ...l })).sort((a, b) => b.created_at.localeCompare(a.created_at)); };
export const saveLead = async (id, f) => {
  await wait();
  const row = { full_name: String(f.full_name).trim(), phone: f.phone?.trim() || null, language: f.language || null, level: f.level || null, source: f.source, status: f.status, campaign_id: f.campaign_id || null, notes: f.notes?.trim() || null, lost_reason: f.status === 'lost' ? (f.lost_reason?.trim() || null) : null, next_follow_up: ['enrolled', 'lost'].includes(f.status) ? null : (f.next_follow_up || null) };
  if (id) { leads = leads.map((l) => (l.id === id ? { ...l, ...row, enrolled_at: row.status === 'enrolled' ? (l.enrolled_at || new Date().toISOString()) : null } : l)); emit(); return { id }; }
  const nid = uid(); leads = [{ id: nid, student_id: null, enrolled_at: row.status === 'enrolled' ? new Date().toISOString() : null, created_at: new Date().toISOString(), updated_at: new Date().toISOString(), ...row }, ...leads]; emit(); return { id: nid };
};
export const deleteLead = async (id) => { await wait(); leads = leads.filter((l) => l.id !== id); leadNotes = leadNotes.filter((n) => n.lead_id !== id); emit(); };
export const listLeadNotes = async (leadId) => { await wait(); return leadNotes.filter((n) => n.lead_id === leadId).sort((a, b) => b.created_at.localeCompare(a.created_at)); };
export const addLeadNote = async (leadId, kind, note) => { await wait(); const n = { id: uid(), lead_id: leadId, kind, note: String(note).trim(), created_at: new Date().toISOString() }; leadNotes = [n, ...leadNotes]; emit(); return { id: n.id }; };

export const listCampaigns = async () => { await wait(); return campaigns.map((c) => ({ ...c })).sort((a, b) => b.start_date.localeCompare(a.start_date)); };
export const saveCampaign = async (id, f) => {
  await wait();
  const row = { name: f.name.trim(), channel: f.channel, start_date: f.start_date, end_date: f.end_date || null, budget_planned: Number(f.budget_planned) || 0, goal: f.goal?.trim() || null, status: f.status || 'planned', notes: f.notes?.trim() || null };
  if (id) { campaigns = campaigns.map((c) => (c.id === id ? { ...c, ...row } : c)); emit(); return { id }; }
  const nid = uid(); campaigns = [{ id: nid, ...row }, ...campaigns]; emit(); return { id: nid };
};
export const deleteCampaign = async (id) => { await wait(); campaigns = campaigns.filter((c) => c.id !== id); leads = leads.map((l) => (l.campaign_id === id ? { ...l, campaign_id: null } : l)); expenses = expenses.map((e) => (e.campaign_id === id ? { ...e, campaign_id: null } : e)); emit(); };
export const marketingReport = async (from, to) => {
  await wait();
  const inP = leads.filter((l) => l.created_at.slice(0, 10) >= from && l.created_at.slice(0, 10) <= to);
  const enr = inP.filter((l) => l.status === 'enrolled');
  const bySource = {}; inP.forEach((l) => { const e = (bySource[l.source] ||= { source: l.source, leads: 0, enrolled: 0 }); e.leads++; if (l.status === 'enrolled') e.enrolled++; });
  const today = ymd(0); const open = leads.filter((l) => ['new', 'contacted', 'trial'].includes(l.status));
  return {
    period: { from, to },
    totals: { leads: inP.length, enrolled: enr.length, lost: inP.filter((l) => l.status === 'lost').length, open: inP.filter((l) => ['new', 'contacted', 'trial'].includes(l.status)).length, conversion_pct: inP.length ? Math.round(enr.length * 1000 / inP.length) / 10 : null, avg_days_to_enrol: enr.length ? 5 : null },
    by_source: Object.values(bySource).map((e) => ({ ...e, conversion_pct: Math.round(e.enrolled * 1000 / e.leads) / 10 })).sort((a, b) => b.leads - a.leads),
    by_campaign: campaigns.map((c) => { const ls = inP.filter((l) => l.campaign_id === c.id); const en = ls.filter((l) => l.status === 'enrolled').length; const spent = expenses.filter((e) => e.campaign_id === c.id).reduce((s, e) => s + Number(e.amount), 0); return { id: c.id, name: c.name, channel: c.channel, status: c.status, budget_planned: c.budget_planned, spent, leads: ls.length, enrolled: en, cost_per_lead: ls.length ? Math.round(spent / ls.length * 100) / 100 : null, cost_per_enrolled: en ? Math.round(spent / en * 100) / 100 : null }; }),
    follow_ups_overdue: open.filter((l) => l.next_follow_up && l.next_follow_up < today).length,
    follow_ups_today: open.filter((l) => l.next_follow_up === today).length,
    money_visible: true
  };
};

let plans = [];
export const listPlans = async () => { await wait(); return plans.map((p) => ({ ...p })); };
export const deletePlan = async (id) => { await wait(); plans = plans.filter((p) => p.id !== id); emit(); };
export async function generatePlan(p) {
  await new Promise((r) => setTimeout(r, 900));
  const content = '## Situation\nThis is the **demo version**, so this plan is a sample written without AI. In the live app the plan is built from your real leads, free seats and campaigns.\n\n## Objectives\n- Fill the free seats in your classes.\n- Follow up every lead within 24 hours.\n\n## Channels and actions\n- **Week 1:** Instagram posts showing a class in action.\n- **Week 2:** WhatsApp message to people who took the placement test.\n- **Week 3:** Flyers near schools.\n- **Week 4:** Review results in the Results tab.\n\n## What to measure\nLeads, enrolled students and cost per student.';
  const row = { id: uid(), title: 'Sample plan for ' + p.month, period_month: p.month + '-01', language: p.language, content, created_at: new Date().toISOString() };
  plans = [row, ...plans]; emit(); return { id: row.id, title: row.title, content };
}

let expenses = [
  { id: 'e1', spent_on: ymd(-3), category: 'rent', amount: 3000, description: 'Monthly rent', campaign_id: null, teacher_id: null, pay_month: null },
  { id: 'e2', spent_on: ymd(-6), category: 'marketing', amount: 450, description: 'Instagram boost', campaign_id: 'c1', teacher_id: null, pay_month: null },
  { id: 'e3', spent_on: ymd(-9), category: 'utilities', amount: 380, description: 'Electricity and internet', campaign_id: null, teacher_id: null, pay_month: null }
];
const mkey = (d) => String(d).slice(0, 7);
export const financeMonthly = async (n = 12) => {
  await wait();
  const out = []; const now = new Date();
  for (let i = n - 1; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1); const k = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
    const income = payments.filter((p) => mkey(p.paid_at) === k).reduce((s, p) => s + Number(p.amount), 0);
    const exp = expenses.filter((e) => mkey(e.spent_on) === k).reduce((s, e) => s + Number(e.amount), 0);
    out.push({ month: k + '-01', income, expenses: exp, profit: income - exp });
  }
  return out;
};
export const financeBreakdown = async (from, to) => {
  await wait(); const m = {};
  expenses.filter((e) => e.spent_on >= from && e.spent_on <= to).forEach((e) => { m[e.category] = (m[e.category] || 0) + Number(e.amount); });
  return Object.entries(m).map(([category, total]) => ({ category, total })).sort((a, b) => b.total - a.total);
};
export const listExpenses = async (from, to) => { await wait(); return expenses.filter((e) => e.spent_on >= from && e.spent_on <= to).map((e) => ({ ...e })).sort((a, b) => b.spent_on.localeCompare(a.spent_on)); };
export const saveExpense = async (f) => { await wait(); const row = { id: uid(), spent_on: f.spent_on, category: f.category, amount: Number(f.amount), description: f.description?.trim() || null, campaign_id: f.campaign_id || null, teacher_id: null, pay_month: null }; expenses = [row, ...expenses]; emit(); return { id: row.id }; };
export const deleteExpense = async (id) => { await wait(); expenses = expenses.filter((e) => e.id !== id); emit(); };

let rates = { t1: 70, t4: 90 };
export const payrollOverview = async (month) => {
  await wait();
  const m = String(month).slice(0, 7);
  return teachers.map((t) => {
    const own = sessions.filter((s) => s.teacher === t.full_name);
    const done = lessons.filter((l) => own.some((s) => s.id === l.session_id) && l.lesson_date.slice(0, 7) === m);
    const mins = done.reduce((n, l) => n + own.find((s) => s.id === l.session_id).dur, 0);
    const rate = rates[t.id] || 0; const hours = Math.round(mins / 60 * 100) / 100;
    const e = expenses.find((x) => x.teacher_id === t.id && x.pay_month === m + '-01');
    return { teacher_id: t.id, full_name: t.full_name, hourly_rate: rate, lessons: done.length, hours, amount: Math.round(hours * rate * 100) / 100, paid: Boolean(e), paid_on: e?.spent_on || null, paid_amount: e?.amount || null };
  });
};
export const setTeacherRate = async (teacherId, rate) => { await wait(); rates = { ...rates, [teacherId]: Number(rate) || 0 }; emit(); return { teacher_id: teacherId }; };
export const payTeacher = async (teacherId, month) => {
  await wait();
  const m = String(month).slice(0, 7); const cur = new Date().toISOString().slice(0, 7);
  if (m > cur) throw new Error('future_month');
  const row = (await payrollOverview(month)).find((r) => r.teacher_id === teacherId);
  if (!row) throw new Error('teacher_not_found'); if (row.paid) throw new Error('already_paid'); if (row.amount <= 0) throw new Error('nothing_to_pay');
  expenses = [{ id: uid(), spent_on: ymd(0), category: 'salaries', amount: row.amount, description: 'Salary ' + row.full_name + ' ' + m, campaign_id: null, teacher_id: teacherId, pay_month: m + '-01' }, ...expenses]; emit(); return 'ok';
};

let tasks = [
  { id: 'k1', title: 'Print new flyers', details: null, owner: 'Secretary', due_date: ymd(-2), priority: 'high', status: 'open', created_at: mdate(6) },
  { id: 'k2', title: 'Call parents of pending students', details: 'Use the Students page filter', owner: 'Secretary', due_date: ymd(2), priority: 'normal', status: 'open', created_at: mdate(2) },
  { id: 'k3', title: 'Renew internet contract', details: null, owner: 'Admin', due_date: null, priority: 'low', status: 'done', created_at: mdate(12) }
];
export const listTasks = async () => { await wait(); return tasks.map((t) => ({ ...t })); };
export const saveTask = async (id, f) => {
  await wait();
  const row = { title: f.title.trim(), details: f.details?.trim() || null, owner: f.owner?.trim() || null, due_date: f.due_date || null, priority: f.priority || 'normal', status: f.status || 'open' };
  if (id) { tasks = tasks.map((t) => (t.id === id ? { ...t, ...row } : t)); emit(); return { id }; }
  const nid = uid(); tasks = [{ id: nid, created_at: new Date().toISOString(), ...row }, ...tasks]; emit(); return { id: nid };
};
export const setTaskStatus = async (id, status) => { await wait(); tasks = tasks.map((t) => (t.id === id ? { ...t, status } : t)); emit(); return { id }; };
export const deleteTask = async (id) => { await wait(); tasks = tasks.filter((t) => t.id !== id); emit(); };

let equipment = [
  { id: 'q1', name: 'Projector', category: 'electronics', room: 2, quantity: 1, condition: 'needs_repair', next_check: null, notes: 'Lamp is dim', created_at: mdate(30) },
  { id: 'q2', name: 'Chairs', category: 'furniture', room: 1, quantity: 16, condition: 'good', next_check: null, notes: null, created_at: mdate(60) },
  { id: 'q3', name: 'Fire extinguisher', category: 'safety', room: null, quantity: 2, condition: 'good', next_check: ymd(-5), notes: null, created_at: mdate(90) }
];
export const listEquipment = async () => { await wait(); return equipment.map((e) => ({ ...e })).sort((a, b) => a.name.localeCompare(b.name)); };
export const saveEquipment = async (id, f) => {
  await wait();
  const row = { name: f.name.trim(), category: f.category || 'other', room: f.room ? Number(f.room) : null, quantity: Math.max(1, Math.floor(Number(f.quantity) || 1)), condition: f.condition || 'good', next_check: f.next_check || null, notes: f.notes?.trim() || null };
  if (id) { equipment = equipment.map((e) => (e.id === id ? { ...e, ...row } : e)); emit(); return { id }; }
  const nid = uid(); equipment = [{ id: nid, created_at: new Date().toISOString(), ...row }, ...equipment]; emit(); return { id: nid };
};
export const deleteEquipment = async (id) => { await wait(); equipment = equipment.filter((e) => e.id !== id); emit(); };

/* ------------------------------ placement test results (demo) ------------------------------ */
const placementDemo = [
  ['p1', 'Salma El Idrissi', '06 11 22 33 44', 'English', 'B1', 72, 70, 75, 66, 60, 'Good control of past tenses. Work on prepositions.', 'Last summer I went to Tangier with my family and we visited the old city.', 3],
  ['p2', 'Yassine Amrani', '06 55 44 33 22', 'French', 'A2', 48, 50, 45, 40, 38, 'Simple sentences are correct. Practise the passé composé.', 'Je suis étudiant. J’habite à Kénitra avec ma famille.', 9],
  ['p3', 'Imane Fassi', '06 99 88 77 66', 'German', 'A1', 25, 30, 20, 20, 15, 'Beginner level. Start with basic greetings and present tense.', 'Ich heisse Imane.', 20]
].map((r) => ({ id: r[0], full_name: r[1], phone: r[2], language: r[3], cefr_level: r[4], confidence: 80, mcq_score: r[5], grammar_score: r[6], vocabulary_score: r[7], reading_score: r[8], writing_score: r[9], feedback: r[10], writing_sample: r[11], ai_graded: true, student_id: null, created_at: mdate(r[12]) }));
export const listPlacementResults = async () => { await wait(); return placementDemo.map((r) => ({ ...r })); };
export const placementResultDetail = async (id) => {
  await wait();
  return Array.from({ length: 12 }, (_, i) => ({ pos: i + 1, lvl: Math.min(5, Math.floor(i / 2)), kind: i >= 10 ? 'r' : i % 2 ? 'v' : 'g', prompt: i >= 10 ? 'Reading question ' + (i - 9) : 'Sample question ' + (i + 1) + ' (demo)', correct: (i * 7 + id.length) % 3 !== 0, points: 1, chosen: 'Answer B', right_answer: 'Answer A' }));
};

/* ------------------------------ test builder (demo) ------------------------------ */
export const AUDIO_BUCKET = 'placement-audio';
export const placementAudioUrl = () => '';
export const listBankQuestions = async (language) => { await wait(); return bankQ.filter((q) => q.language === language).map((q) => ({ ...q })); };
export const listBankPassages = async (language) => { await wait(); return bankP.filter((q) => q.language === language).map((q) => ({ ...q })); };
export const questionStats = async (language) => { await wait(); return bankQ.filter((q) => q.language === language && q.id % 3 === 0).map((q) => ({ question_id: q.id, answered: 12, right_count: q.level < 3 ? 10 : 4 })); };
export const saveBankQuestion = async (q) => {
  await wait();
  if (bankQ.some((x) => x.language === q.language && x.prompt === q.prompt && x.id !== q.id)) throw Object.assign(new Error('duplicate'), { code: '23505' });
  const row = { ...q, passage_id: q.kind === 'r' || q.kind === 'l' ? q.passage_id : null };
  if (q.id) bankQ = bankQ.map((x) => (x.id === q.id ? { ...x, ...row } : x)); else bankQ = [...bankQ, { ...row, id: ++bankSeq }];
  emit(); return row;
};
export const deleteBankQuestion = async (id) => { await wait(); bankQ = bankQ.filter((x) => x.id !== id); emit(); };
export const setQuestionActive = async (id, active) => { await wait(); bankQ = bankQ.map((x) => (x.id === id ? { ...x, active } : x)); emit(); };
export const saveBankPassage = async (p) => {
  await wait();
  const row = { language: p.language, kind: p.kind, level: p.level, title: p.title || null, body: p.kind === 'reading' ? p.body : null, audio_path: p.kind === 'listening' ? p.audio_path : null, active: p.active };
  if (p.id) bankP = bankP.map((x) => (x.id === p.id ? { ...x, ...row } : x)); else bankP = [...bankP, { ...row, id: ++bankSeq }];
  emit(); return row;
};
export const deleteBankPassage = async (p) => { await wait(); bankP = bankP.filter((x) => x.id !== p.id); bankQ = bankQ.filter((x) => x.passage_id !== p.id); emit(); };
export const uploadPlacementAudio = async (file) => { await wait(); return 'demo-' + (file && file.name ? file.name.replace(/[^A-Za-z0-9._-]/g, '') : 'clip.mp3'); };
export const removePlacementAudio = async () => {};
export const getPlacementSettings = async (language) => { await wait(); return { config: { ...cfgOf(language) }, thresholds: thOf(language).map((x) => ({ ...x })) }; };
export const savePlacementSettings = async (language, config, thresholds) => { await wait(); placeCfg[language] = { ...cfgOf(language), ...config }; placeTh[language] = thresholds.map((x) => ({ ...x })); emit(); };
export const deletePlacementResult = async (id) => { await wait(); const i = placementDemo.findIndex((r) => r.id === id); if (i >= 0) placementDemo.splice(i, 1); emit(); };

/* ------------------------------ student progression page (demo) ------------------------------ */
export const studentProgress = async (id) => {
  await wait();
  const s = students.find((x) => x.id === id);
  if (!s) throw new Error('not_found');
  const ex = [['Quiz 1', 'quiz', 40, 14, 20, 62], ['Midterm', 'midterm', 25, 12, 20, 58], ['Quiz 2', 'quiz', 12, 16, 20, 66], ['Final', 'final', 3, 17, 20, 64]];
  return {
    student: { id: s.id, full_name: s.full_name, language: s.language, level: s.level, track: s.track, status: s.status, registered_at: s.registered_at, phone: s.phone },
    class: { title: s.track, teacher: 'Karim Benali', level: s.level, day: 0, start_min: 1110, dur_min: 90 },
    levels: [{ level: 'A1', date: mdate(120) }, { level: s.level || 'A2', date: mdate(40) }],
    attendance: { present: 14, late: 2, absent: 3, total: 19, months: [{ month: ymd(-60).slice(0, 7), present: 5, late: 1, absent: 2 }, { month: ymd(-30).slice(0, 7), present: 5, late: 1, absent: 0 }, { month: ymd(0).slice(0, 7), present: 4, late: 0, absent: 1 }], recent: [{ date: ymd(-2), status: 'present' }, { date: ymd(-9), status: 'late', note: null }, { date: ymd(-16), status: 'absent' }, { date: ymd(-23), status: 'present' }] },
    exams: ex.map((e, i) => ({ exam_id: 'x' + i, title: e[0], kind: e[1], date: ymd(-e[2]), max: e[4], score: e[3], absent: false, pct: Math.round(e[3] / e[4] * 100), class_avg_pct: e[5] })),
    exercises: [{ title: 'Weekly exercise 1', week: ymd(-14), sent_at: mdate(14), submitted_at: mdate(12), score: 15, feedback: 'Good work. Check the past tense.', graded: true }, { title: 'Weekly exercise 2', week: ymd(-7), sent_at: mdate(7), submitted_at: null, score: null, feedback: null, graded: false }],
    staff_view: true,
    placement: [{ id: 'pp', date: s.registered_at, level: s.level || 'A2', mcq: 64, writing: 55 }],
    payments: { fee: Number(s.tuition_fee) || 0, paid: 0, due_date: null, recent: [] }
  };
};

/* ------------------------------ student portal (demo: any phone, code 123456) ------------------------------ */
export const studentLoginStart = async (phone) => { await wait(); if (!/^\+?[0-9 ()-]{8,20}$/.test(phone)) throw Object.assign(new Error('invalid_phone'), { status: 400 }); return { sent: true }; };
export const studentLoginVerify = async (phone, code) => {
  await wait();
  if (code !== '123456') throw Object.assign(new Error('wrong_code'), { status: 401 });
  return { token: 'demo-token', students: students.slice(0, 2).map((x) => ({ id: x.id, full_name: x.full_name })) };
};
export const studentMe = async (token, studentId) => {
  await wait();
  if (token !== 'demo-token') throw Object.assign(new Error('unauthorized'), { status: 401 });
  const list = students.slice(0, 2).map((x) => ({ id: x.id, full_name: x.full_name }));
  const p = await studentProgress(studentId || list[0].id);
  return { students: list, progress: { ...p, staff_view: false, self: true, student: { ...p.student, phone: null }, payments: { ...p.payments, recent: [] } } };
};

export const studentPasswordLogin = async (name, password) => {
  await wait();
  const st = students.find((x) => x.full_name.toLowerCase() === String(name).trim().toLowerCase());
  if (!st || String(password).toLowerCase().replace(/[\s-]/g, '') !== 'demo2345') throw Object.assign(new Error('wrong_login'), { status: 401 });
  return { token: 'demo-token', students: [{ id: st.id, full_name: st.full_name }] };
};
let demoPw = {};
export const setStudentPassword = async (id) => { await wait(); demoPw[id] = new Date().toISOString(); return 'demo-2345'; };
export const studentPasswordInfo = async (id) => { await wait(); return demoPw[id] || null; };

export const classPasswordCounts = async (sessionId) => { await wait(); const l = students.filter((x) => x.status !== 'inactive' && (!sessionId || x.session_id === sessionId)); return { total: l.length, without_password: l.filter((x) => !demoPw[x.id]).length }; };
export const classSetPasswords = async (sessionId, onlyMissing) => {
  await wait();
  const l = students.filter((x) => x.status !== 'inactive' && (!sessionId || x.session_id === sessionId) && (!onlyMissing || !demoPw[x.id]));
  return l.map((x, i) => { demoPw[x.id] = new Date().toISOString(); return { student_id: x.id, full_name: x.full_name, phone: x.phone, password: 'k7m' + (i % 10) + '-x4n2' }; });
};
export const studentChangePassword = async (token, current, next) => {
  await wait();
  if (String(current).toLowerCase().replace(/[\s-]/g, '') !== 'demo2345') throw Object.assign(new Error('wrong_password'), { status: 403 });
  if (String(next).length < 8 || /^\d+$/.test(next)) throw Object.assign(new Error('weak_password'), { status: 400 });
  return { ok: true };
};
