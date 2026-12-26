/**
 * MAAMOURA AI – read-only tools (permission level 1).
 * Every tool runs through the SIGNED-IN USER's Supabase client, so Row Level Security decides what can be read.
 * Totals and rates are computed here in code, never by the language model.
 */
import { weekStartFor } from './weeks.js';

export class ToolError extends Error {}

const TZ = 'Africa/Casablanca';
export const todayMA = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(now);
const addDays = (iso, n) => { const d = new Date(iso + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const TRACKS = ['German', 'French', 'English', 'Spanish', 'Web Dev'];
const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const cents = (n) => Math.round(Number(n || 0) * 100);
const mad = (c) => Math.round(c) / 100;
const pct = (a, b) => (b > 0 ? Math.round((a / b) * 1000) / 10 : null);

const dateArg = (v, fallback) => {
  if (v == null || v === '') return fallback;
  if (!ISO.test(String(v)) || Number.isNaN(Date.parse(v + 'T12:00:00Z'))) throw new ToolError('invalid_date: use YYYY-MM-DD');
  return String(v);
};
const intArg = (v, def, min, max) => { if (v == null || v === '') return def; const n = Math.floor(Number(v)); if (!Number.isFinite(n)) throw new ToolError('invalid_number'); return Math.min(max, Math.max(min, n)); };
/** free text that is safe to put in a PostgREST filter */
const textArg = (v, max = 60) => { if (v == null || v === '') return ''; return String(v).replace(/[^\p{L}\p{N} +'\-]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, max); };
const enumArg = (v, list, label) => { if (v == null || v === '') return null; const hit = list.find((x) => x.toLowerCase() === String(v).toLowerCase()); if (!hit) throw new ToolError(`invalid ${label}: one of ${list.join(', ')}`); return hit; };
const limited = (arr, n = 40) => ({ items: arr.slice(0, n), total: arr.length, truncated: arr.length > n });

/** reads every page (PostgREST returns at most 1000 rows per request) */
async function all(build, maxPages = 10) {
  const rows = [];
  for (let p = 0; p < maxPages; p++) {
    const { data, error } = await build().range(p * 1000, p * 1000 + 999);
    if (error) throw error;
    rows.push(...data);
    if (data.length < 1000) return { rows, truncated: false };
  }
  return { rows, truncated: true };
}
const check = ({ data, error }) => { if (error) throw error; return data; };

async function sessionsById(db, ctx) {
  if (!ctx.sessions) {
    const rows = check(await db.from('timetable_sessions').select('id,title,track,level,teacher,room,mode,day,start_min,dur_min,cap,enrolled,price_mad'));
    ctx.sessions = new Map(rows.map((s) => [s.id, s]));
  }
  return ctx.sessions;
}
const hhmm = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');

const classLabel = (s) => `${s.title} (${DAYS[s.day]} ${hhmm(s.start_min)})`;   // two classes can share a title

/* ---------------------------------------------------------------- tools */

const find_students = {
  roles: ['admin', 'staff'],
  source: 'Students',
  description: 'Search students by name or phone, and/or filter by language, CEFR level, status or class. Use for questions about who is registered, inactive, or in a given class or level.',
  parameters: { type: 'OBJECT', properties: {
    query: { type: 'STRING', description: 'part of the name or phone number' },
    language: { type: 'STRING', description: 'German, French, English, Spanish or Web Dev' },
    level: { type: 'STRING', description: 'A1, A2, B1, B2, C1 or C2' },
    status: { type: 'STRING', description: 'pending, active or inactive' },
    class_title: { type: 'STRING', description: 'part of the class title' },
    limit: { type: 'INTEGER', description: 'max rows, default 25, max 50' } } },
  async run(db, a, ctx) {
    const limit = intArg(a.limit, 25, 1, 50);
    const q = textArg(a.query);
    const language = enumArg(a.language, TRACKS, 'language');
    const level = enumArg(a.level, LEVELS, 'level');
    const status = enumArg(a.status, ['pending', 'active', 'inactive'], 'status');
    const classTitle = textArg(a.class_title);
    const sess = await sessionsById(db, ctx);
    let ids = null;
    if (classTitle) { ids = [...sess.values()].filter((s) => s.title.toLowerCase().includes(classTitle.toLowerCase())).map((s) => s.id); if (!ids.length) return { data: { total_matching: 0, students: [] }, rows: 0 }; }
    let qb = db.from('students_overview').select('id,full_name,phone,language,level,track,status,session_id,payment_status,registered_at', { count: 'exact' }).order('registered_at', { ascending: false }).limit(limit);
    if (q) qb = qb.or(`full_name.ilike.%${q}%,phone.ilike.%${q}%`);
    if (language) qb = qb.eq('language', language);
    if (level) qb = qb.eq('level', level);
    if (status) qb = qb.eq('status', status);
    if (ids) qb = qb.in('session_id', ids);
    const { data, error, count } = await qb;
    if (error) throw error;
    return { data: { total_matching: count, shown: data.length, students: data.map((s) => ({ id: s.id, name: s.full_name, phone: s.phone, language: s.language, level: s.level, track: s.track, status: s.status, class: sess.get(s.session_id)?.title || null, payment_status: s.payment_status, registered_on: s.registered_at.slice(0, 10) })) }, rows: data.length };
  }
};

const get_student_profile = {
  roles: ['admin', 'staff'],
  source: 'Students, Payments, Attendance',
  description: 'Full profile of ONE student: class, level, fee and payments, attendance summary (last 90 days) and placement test. Give either student_id or the name.',
  parameters: { type: 'OBJECT', properties: { student_id: { type: 'STRING' }, name: { type: 'STRING', description: 'full or partial name' } } },
  async run(db, a, ctx) {
    let id = a.student_id && UUID.test(String(a.student_id)) ? String(a.student_id) : null;
    if (!id) {
      const n = textArg(a.name);
      if (!n) throw new ToolError('give student_id or name');
      const { data, error } = await db.from('students_overview').select('id,full_name,session_id').ilike('full_name', `%${n}%`).limit(6);
      if (error) throw error;
      if (!data.length) return { data: { found: false }, rows: 0 };
      const sess = await sessionsById(db, ctx);
      if (data.length > 1) return { data: { found: true, ambiguous: true, candidates: data.map((s) => ({ id: s.id, name: s.full_name, class: sess.get(s.session_id)?.title || null })), note: 'Several students match; ask which one.' }, rows: data.length };
      id = data[0].id;
    }
    const sess = await sessionsById(db, ctx);
    const s = check(await db.from('students_overview').select('*').eq('id', id).maybeSingle());
    if (!s) return { data: { found: false }, rows: 0 };
    const since = addDays(todayMA(), -90);
    const [pay, att, place] = await Promise.all([
      db.from('payments').select('amount,method,paid_at,note').eq('student_id', id).order('paid_at', { ascending: false }).limit(20),
      db.from('attendance_records').select('class_date,status').eq('student_id', id).gte('class_date', since).order('class_date', { ascending: false }),
      db.from('placement_results').select('cefr_level,confidence,created_at').eq('student_id', id).order('created_at', { ascending: false }).limit(1)
    ]);
    const payments = check(pay); const marks = check(att); const placement = check(place);
    const paidC = payments.reduce((t, p) => t + cents(p.amount), 0);
    const count = (k) => marks.filter((m) => m.status === k).length;
    return { data: {
      found: true, id, name: s.full_name, phone: s.phone, language: s.language, level: s.level, status: s.status, class: sess.get(s.session_id)?.title || null,
      registered_on: s.registered_at.slice(0, 10), fee_mad: Number(s.tuition_fee), paid_mad: mad(Number(s.paid) * 100), balance_mad: mad(Math.max(0, cents(s.tuition_fee) - cents(s.paid))), due_date: s.due_date, payment_status: s.payment_status,
      last_payments: payments.slice(0, 5).map((p) => ({ amount_mad: Number(p.amount), method: p.method, date: p.paid_at.slice(0, 10) })), payments_listed_total_mad: mad(paidC),
      attendance_last_90_days: marks.length ? { marks: marks.length, present: count('present'), late: count('late'), absent: count('absent'), attendance_rate_pct: pct(count('present') + count('late'), marks.length), last_marked: marks[0].class_date } : { marks: 0, note: 'No attendance has been recorded for this student in the last 90 days.' },
      placement_test: placement[0] ? { level: placement[0].cefr_level, date: placement[0].created_at.slice(0, 10) } : null
    }, rows: 1 };
  }
};

const list_classes = {
  roles: ['admin', 'staff', 'teacher'],
  source: 'Classes',
  description: 'List classes with schedule, room, teacher, enrolment and fill rate. Use for schedule questions and to find classes with low enrolment (set underfilled_below_pct).',
  parameters: { type: 'OBJECT', properties: {
    track: { type: 'STRING', description: 'German, French, English, Spanish or Web Dev' },
    teacher: { type: 'STRING', description: 'part of the teacher name' },
    day: { type: 'STRING', description: 'Monday to Saturday' },
    underfilled_below_pct: { type: 'INTEGER', description: 'only classes whose fill rate is below this percentage' } } },
  async run(db, a, ctx) {
    const track = enumArg(a.track, TRACKS, 'track'); const day = enumArg(a.day, DAYS, 'day'); const teacher = textArg(a.teacher).toLowerCase();
    const below = a.underfilled_below_pct == null ? null : intArg(a.underfilled_below_pct, 50, 1, 100);
    let rows = [...(await sessionsById(db, ctx)).values()];
    if (track) rows = rows.filter((s) => s.track === track);
    if (day) rows = rows.filter((s) => DAYS[s.day] === day);
    if (teacher) rows = rows.filter((s) => s.teacher.toLowerCase().includes(teacher));
    const out = rows.map((s) => ({ id: s.id, title: s.title, track: s.track, level: s.level, teacher: s.teacher, day: DAYS[s.day], start: hhmm(s.start_min), end: hhmm(s.start_min + s.dur_min), room: s.room, mode: s.mode === 'online' ? 'online' : 'in person', enrolled: s.enrolled, capacity: s.cap, fill_pct: pct(s.enrolled, s.cap), monthly_price_mad: s.price_mad }))
      .filter((s) => below == null || s.fill_pct < below).sort((x, y) => DAYS.indexOf(x.day) - DAYS.indexOf(y.day) || x.start.localeCompare(y.start));
    return { data: { classes: out, count: out.length, note: 'Room and teacher double-bookings are blocked by the database, so schedule conflicts cannot exist.' }, rows: out.length };
  }
};

const payments_summary = {
  roles: ['admin', 'staff'],
  source: 'Payments',
  description: 'Revenue actually received (payments table) between two dates, optionally grouped by language, payment method or month, with the previous period of the same length for comparison. Defaults to the current month.',
  parameters: { type: 'OBJECT', properties: {
    from: { type: 'STRING', description: 'YYYY-MM-DD, default first day of this month' },
    to: { type: 'STRING', description: 'YYYY-MM-DD, default today' },
    group_by: { type: 'STRING', description: 'language, method, month or none' } } },
  async run(db, a) {
    const today = todayMA();
    const from = dateArg(a.from, today.slice(0, 8) + '01'); const to = dateArg(a.to, today);
    if (from > to) throw new ToolError('from must be before to');
    const groupBy = enumArg(a.group_by || 'none', ['language', 'method', 'month', 'none'], 'group_by');
    const span = Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1;
    if (span > 800) throw new ToolError('period too long (max about 2 years)');
    const fetchPeriod = (f, t) => all(() => db.from('payments').select('amount,method,paid_at,students(language,track)').gte('paid_at', f + 'T00:00:00+01:00').lte('paid_at', t + 'T23:59:59.999+01:00').order('paid_at'));
    const prevTo = addDays(from, -1); const prevFrom = addDays(from, -span);
    const [cur, prev] = await Promise.all([fetchPeriod(from, to), fetchPeriod(prevFrom, prevTo)]);
    const total = cur.rows.reduce((t, p) => t + cents(p.amount), 0);
    const prevTotal = prev.rows.reduce((t, p) => t + cents(p.amount), 0);
    const keyOf = { language: (p) => p.students?.language || p.students?.track || 'Unknown', method: (p) => p.method, month: (p) => p.paid_at.slice(0, 7), none: () => 'all' }[groupBy];
    const g = new Map();
    cur.rows.forEach((p) => { const k = keyOf(p); const e = g.get(k) || { c: 0, n: 0 }; e.c += cents(p.amount); e.n++; g.set(k, e); });
    const groups = [...g.entries()].map(([key, e]) => ({ key, total_mad: mad(e.c), payments: e.n, share_pct: pct(e.c, total) })).sort((x, y) => (groupBy === 'month' ? x.key.localeCompare(y.key) : y.total_mad - x.total_mad));
    return { data: {
      period: { from, to }, total_mad: mad(total), payments_count: cur.rows.length,
      previous_period: { from: prevFrom, to: prevTo, total_mad: mad(prevTotal), payments_count: prev.rows.length },
      change_vs_previous_pct: prevTotal > 0 ? Math.round(((total - prevTotal) / prevTotal) * 1000) / 10 : null,
      grouped_by: groupBy, groups, truncated: cur.truncated || prev.truncated
    }, rows: cur.rows.length };
  }
};

const unpaid_students = {
  roles: ['admin', 'staff'],
  source: 'Students, Payments',
  description: 'Students with an outstanding balance (fee minus payments), largest first, with totals. Set overdue_only for students past their due date.',
  parameters: { type: 'OBJECT', properties: { overdue_only: { type: 'BOOLEAN' }, limit: { type: 'INTEGER', description: 'default 30, max 50' } } },
  async run(db, a, ctx) {
    const sess = await sessionsById(db, ctx);
    const { rows } = await all(() => db.from('students_overview').select('id,full_name,phone,tuition_fee,paid,due_date,payment_status,status,session_id').neq('status', 'inactive').gt('tuition_fee', 0).order('id'));
    const today = todayMA();
    let list = rows.map((s) => ({ s, bal: Math.max(0, cents(s.tuition_fee) - cents(s.paid)) })).filter((x) => x.bal > 0);
    if (a.overdue_only) list = list.filter((x) => x.s.due_date && x.s.due_date < today);
    list.sort((x, y) => y.bal - x.bal);
    const limit = intArg(a.limit, 30, 1, 50);
    const total = list.reduce((t, x) => t + x.bal, 0);
    return { data: {
      as_of: today, students_with_balance: list.length, total_outstanding_mad: mad(total),
      overdue_count: list.filter((x) => x.s.due_date && x.s.due_date < today).length,
      students: list.slice(0, limit).map(({ s, bal }) => ({ id: s.id, name: s.full_name, phone: s.phone, class: sess.get(s.session_id)?.title || null, fee_mad: Number(s.tuition_fee), paid_mad: Number(s.paid), balance_mad: mad(bal), due_date: s.due_date, days_overdue: s.due_date && s.due_date < today ? Math.round((Date.parse(today) - Date.parse(s.due_date)) / 86400000) : 0 })),
      truncated: list.length > limit
    }, rows: Math.min(list.length, limit) };
  }
};

const attendance_report = {
  roles: ['admin', 'staff', 'teacher'],
  source: 'Attendance',
  description: 'Attendance analysis over a period (default last 30 days): rates per class and per student, students with repeated absences, students not seen recently, and which classes have NO attendance recorded. Attendance only exists from the day the sheet started being used.',
  parameters: { type: 'OBJECT', properties: {
    from: { type: 'STRING', description: 'YYYY-MM-DD' }, to: { type: 'STRING', description: 'YYYY-MM-DD' },
    class_title: { type: 'STRING', description: 'part of a class title' },
    min_absences: { type: 'INTEGER', description: 'flag students with at least this many absences, default 2' } } },
  async run(db, a, ctx) {
    const today = todayMA();
    const to = dateArg(a.to, today); const from = dateArg(a.from, addDays(to, -29));
    if (from > to) throw new ToolError('from must be before to');
    const minAbs = intArg(a.min_absences, 2, 1, 50); const ct = textArg(a.class_title).toLowerCase();
    const { data: raw, error } = await db.rpc('attendance_export', { p_from: from, p_to: to });
    if (error) throw error;
    const first = check(await db.from('attendance_records').select('class_date').order('class_date', { ascending: true }).limit(1));
    const rows = raw.filter((r) => !ct || r.session_title.toLowerCase().includes(ct));
    const sess = await sessionsById(db, ctx);
    const classes = new Map(); const students = new Map();
    for (const r of rows) {
      const c = classes.get(r.session_id) || { title: r.session_title, dates: new Set(), present: 0, late: 0, absent: 0 };
      c.dates.add(r.class_date); c[r.status]++; classes.set(r.session_id, c);
      const s = students.get(r.student_id) || { name: r.student_name, class: r.session_title, present: 0, late: 0, absent: 0, last_present: null };
      s[r.status]++; if (r.status !== 'absent' && (!s.last_present || r.class_date > s.last_present)) s.last_present = r.class_date;
      students.set(r.student_id, s);
    }
    const classList = [...classes.values()].map((c) => ({ class: c.title, sessions_recorded: c.dates.size, present: c.present, late: c.late, absent: c.absent, attendance_rate_pct: pct(c.present + c.late, c.present + c.late + c.absent) }));
    const studentList = [...students.entries()].map(([id, s]) => { const marks = s.present + s.late + s.absent; return { id, name: s.name, class: s.class, marks, present: s.present, late: s.late, absent: s.absent, attendance_rate_pct: pct(s.present + s.late, marks), last_present: s.last_present, days_since_last_present: s.last_present ? Math.round((Date.parse(to) - Date.parse(s.last_present)) / 86400000) : null }; });
    const flagged = studentList.filter((s) => s.absent >= minAbs).sort((x, y) => y.absent - x.absent);
    const noRecords = [...sess.values()].filter((s) => (!ct || s.title.toLowerCase().includes(ct)) && !classes.has(s.id)).map(classLabel);
    return { data: {
      period: { from, to }, attendance_recorded_since: first[0]?.class_date || null, marks_in_period: rows.length,
      classes: classList, students_with_repeated_absences: limited(flagged, 25), classes_without_any_record_in_period: noRecords,
      note: rows.length ? undefined : 'No attendance has been recorded in this period, so no analysis is possible.', truncated: raw.length >= 5000
    }, rows: rows.length };
  }
};

const exercise_status = {
  roles: ['admin', 'staff', 'teacher'],
  source: 'Exercises',
  description: 'Weekly exercises for a week (default current week): status per course (draft, approved, sent) with counts of students reached, opened, submitted and graded.',
  parameters: { type: 'OBJECT', properties: { week_start: { type: 'STRING', description: 'Monday as YYYY-MM-DD, default this week' } } },
  async run(db, a) {
    const week = dateArg(a.week_start, weekStartFor());
    const data = check(await db.from('exercises').select('title,course_title,track,level,status,exercise_deliveries(status,opened_at,exercise_submissions(submitted_at,graded_at))').eq('week_start', week).order('course_title'));
    const out = data.map((e) => {
      const dl = e.exercise_deliveries || []; const subs = dl.map((d) => (Array.isArray(d.exercise_submissions) ? d.exercise_submissions[0] : d.exercise_submissions)).filter(Boolean);
      return { course: e.course_title, title: e.title, status: e.status, delivered: dl.length, sent_ok: dl.filter((d) => d.status === 'sent').length, opened: dl.filter((d) => d.opened_at).length, submitted: subs.length, graded: subs.filter((s) => s.graded_at).length, waiting_for_grade: subs.filter((s) => !s.graded_at).length };
    });
    return { data: { week_start: week, exercises: out, count: out.length, note: out.length ? undefined : 'No exercises exist for this week.' }, rows: out.length };
  }
};

const registrations_trend = {
  roles: ['admin', 'staff'],
  source: 'Students, Placement tests',
  description: 'New registrations per month and language, how students arrived (staff vs placement test), and the placement-test funnel: people who took the level test but never enrolled (lost potential students).',
  parameters: { type: 'OBJECT', properties: { months: { type: 'INTEGER', description: 'how many months back, default 6, max 24' } } },
  run: null
};
registrations_trend.run = async function run(db, a) {
  const months = intArg(a.months, 6, 1, 24);
  const today = todayMA(); const [y, m] = today.split('-').map(Number);
  const startD = new Date(Date.UTC(y, m - 1 - (months - 1), 1)); const since = startD.toISOString().slice(0, 10);
  const [st, pr] = await Promise.all([
    all(() => db.from('students').select('registered_at,language,source,status').gte('registered_at', since + 'T00:00:00+01:00').order('registered_at')),
    all(() => db.from('placement_results').select('full_name,language,cefr_level,student_id,created_at').gte('created_at', since + 'T00:00:00+01:00').order('created_at', { ascending: false }))
  ]);
  const byMonth = new Map();
  st.rows.forEach((s) => { const k = s.registered_at.slice(0, 7); const e = byMonth.get(k) || { month: k, registrations: 0, by_language: {}, from_placement_test: 0 }; e.registrations++; const l = s.language || 'Unknown'; e.by_language[l] = (e.by_language[l] || 0) + 1; if (s.source === 'placement_test') e.from_placement_test++; byMonth.set(k, e); });
  const lost = pr.rows.filter((r) => !r.student_id);
  const lostBy = {}; lost.forEach((r) => { const k = r.language + ' ' + r.cefr_level; lostBy[k] = (lostBy[k] || 0) + 1; });
  return { data: {
    since, months, registrations_total: st.rows.length, per_month: [...byMonth.values()].sort((x, y) => x.month.localeCompare(y.month)),
    placement_tests_taken: pr.rows.length, placement_tests_enrolled: pr.rows.length - lost.length, placement_tests_not_enrolled: lost.length,
    conversion_pct: pct(pr.rows.length - lost.length, pr.rows.length), not_enrolled_by_language_and_level: lostBy,
    recent_not_enrolled: lost.slice(0, 10).map((r) => ({ name: r.full_name, language: r.language, level: r.cefr_level, date: r.created_at.slice(0, 10) })),
    truncated: st.truncated || pr.truncated
  }, rows: st.rows.length + pr.rows.length };
};

const exam_results_report = {
  roles: ['admin', 'staff', 'teacher'],
  source: 'Exams',
  description: 'Exam and test results over a period (default last 180 days): per exam the entered count, average, best and lowest score and absences; per class the average percentage; students below a pass threshold (default 50% of the maximum) and students whose last result dropped versus the previous one. Scores are compared as percentages of each exam maximum. Optional filters: class_title, student_name.',
  parameters: { type: 'OBJECT', properties: {
    from: { type: 'STRING', description: 'YYYY-MM-DD' }, to: { type: 'STRING', description: 'YYYY-MM-DD' },
    class_title: { type: 'STRING', description: 'part of a class title' }, student_name: { type: 'STRING', description: 'part of a student name' },
    pass_pct: { type: 'INTEGER', description: 'threshold in percent of the maximum score, default 50' } } },
  async run(db, a) {
    const today = todayMA();
    const to = dateArg(a.to, today); const from = dateArg(a.from, addDays(to, -179));
    if (from > to) throw new ToolError('from must be before to');
    const passPct = intArg(a.pass_pct, 50, 1, 100); const ct = textArg(a.class_title).toLowerCase(); const sn = textArg(a.student_name).toLowerCase();
    const { data: raw, error } = await db.rpc('exam_export', { p_from: from, p_to: to });
    if (error) throw error;
    const ov = await db.rpc('exam_overview', {});
    if (ov.error) throw ov.error;
    const rows = raw.filter((r) => (!ct || r.session_title.toLowerCase().includes(ct)) && (!sn || r.student_name.toLowerCase().includes(sn)));
    const exams = new Map(); const students = new Map(); const classes = new Map();
    for (const r of rows) {
      const e = exams.get(r.exam_id) || { exam: r.exam_title, kind: r.kind, date: r.exam_date, class: r.session_title, max: Number(r.max_score), scores: [], absent: 0 };
      if (r.absent) e.absent++; else if (r.score != null) e.scores.push(Number(r.score));
      exams.set(r.exam_id, e);
      if (!r.absent && r.score != null) {
        const p = (Number(r.score) / Number(r.max_score)) * 100;
        const s = students.get(r.student_id) || { name: r.student_name, class: r.session_title, results: [], absent: 0 };
        s.results.push({ date: r.exam_date, exam: r.exam_title, pct: Math.round(p * 10) / 10 }); students.set(r.student_id, s);
        const c = classes.get(r.session_id) || { class: r.session_title, sum: 0, n: 0 }; c.sum += p; c.n++; classes.set(r.session_id, c);
      } else if (r.absent) {
        const s = students.get(r.student_id) || { name: r.student_name, class: r.session_title, results: [], absent: 0 }; s.absent++; students.set(r.student_id, s);
      }
    }
    const round2 = (n) => Math.round(n * 100) / 100;
    const examList = [...exams.values()].sort((x, y) => y.date.localeCompare(x.date)).map((e) => ({
      exam: e.exam, kind: e.kind, date: e.date, class: e.class, max_score: e.max, results_entered: e.scores.length, absent: e.absent,
      average: e.scores.length ? round2(e.scores.reduce((p, c) => p + c, 0) / e.scores.length) : null,
      average_pct: e.scores.length ? Math.round((e.scores.reduce((p, c) => p + c, 0) / e.scores.length / e.max) * 1000) / 10 : null,
      best: e.scores.length ? Math.max(...e.scores) : null, lowest: e.scores.length ? Math.min(...e.scores) : null
    }));
    const studentList = [...students.entries()].map(([id, s]) => {
      const sorted = [...s.results].sort((x, y) => x.date.localeCompare(y.date));
      const avg = sorted.length ? Math.round((sorted.reduce((p, c) => p + c.pct, 0) / sorted.length) * 10) / 10 : null;
      const last = sorted[sorted.length - 1]; const prev = sorted[sorted.length - 2];
      return { id, name: s.name, class: s.class, exams_taken: sorted.length, exams_missed: s.absent, average_pct: avg, last_result_pct: last?.pct ?? null, last_exam: last?.exam ?? null, change_vs_previous_pct_points: last && prev ? Math.round((last.pct - prev.pct) * 10) / 10 : null };
    });
    const below = studentList.filter((s) => s.average_pct != null && s.average_pct < passPct).sort((x, y) => x.average_pct - y.average_pct);
    const dropped = studentList.filter((s) => s.change_vs_previous_pct_points != null && s.change_vs_previous_pct_points <= -10).sort((x, y) => x.change_vs_previous_pct_points - y.change_vs_previous_pct_points);
    const without = ov.data.filter((e) => e.entered === 0 && e.exam_date <= today && e.exam_date >= from && e.exam_date <= to && (!ct || e.session_title.toLowerCase().includes(ct))).map((e) => ({ exam: e.title, class: e.session_title, date: e.exam_date }));
    return { data: {
      period: { from, to }, pass_threshold_pct: passPct, results_in_period: rows.length,
      exams: limited(examList, 25), class_averages_pct: [...classes.values()].map((c) => ({ class: c.class, average_pct: Math.round((c.sum / c.n) * 10) / 10, results: c.n })),
      students_below_threshold: limited(below, 25), students_with_a_drop_of_10_points_or_more: limited(dropped, 25),
      students: sn ? limited(studentList, 25) : undefined,
      exams_with_no_results_entered_yet: without,
      note: rows.length ? undefined : 'No exam results have been recorded in this period, so no analysis is possible.', truncated: raw.length >= 5000
    }, rows: rows.length };
  }
};

const lessons_report = {
  roles: ['admin', 'staff', 'teacher'],
  source: 'Lesson log',
  description: 'What was actually taught: lesson log entries (date, class, topic, content covered, homework) over a period (default last 30 days), plus classes that held sessions but have no lesson entry recently. Use it to answer "what did class X study?" and to propose exercise topics.',
  parameters: { type: 'OBJECT', properties: {
    from: { type: 'STRING', description: 'YYYY-MM-DD' }, to: { type: 'STRING', description: 'YYYY-MM-DD' },
    class_title: { type: 'STRING', description: 'part of a class title' } } },
  async run(db, a, ctx) {
    const today = todayMA();
    const to = dateArg(a.to, today); const from = dateArg(a.from, addDays(to, -29));
    if (from > to) throw new ToolError('from must be before to');
    const ct = textArg(a.class_title).toLowerCase();
    const { data: raw, error } = await db.rpc('lesson_export', { p_from: from, p_to: to });
    if (error) throw error;
    const rows = raw.filter((r) => !ct || r.session_title.toLowerCase().includes(ct));
    const sess = await sessionsById(db, ctx);
    const have = new Set(rows.map((r) => r.session_id));
    const missing = [...sess.values()].filter((s) => (!ct || s.title.toLowerCase().includes(ct)) && !have.has(s.id)).map(classLabel);
    return { data: {
      period: { from, to }, entries: limited(rows.map((r) => ({ date: r.lesson_date, class: r.session_title, level: r.level, topic: r.topic, content: r.content, homework: r.homework })), 30),
      classes_without_lesson_entries_in_period: missing,
      note: rows.length ? undefined : 'No lessons have been logged in this period.'
    }, rows: rows.length };
  }
};

/* ---------------------------------------------------------------- marketing + centre management */
const SOURCES = ['facebook', 'instagram', 'tiktok', 'whatsapp', 'google', 'walk_in', 'referral', 'flyers', 'website', 'placement_test', 'other'];

const marketing_report = {
  roles: ['admin', 'staff'],
  source: 'Leads, Campaigns',
  description: 'Marketing results over a period (default last 90 days): number of leads, how many enrolled, conversion rate, average days to enrol, results by lead source and by campaign, follow-ups overdue or due today. Campaign spend and cost per lead/enrolled student are only present for admins. Use it for "which channel brings the most students?", "how is the Instagram campaign doing?".',
  parameters: { type: 'OBJECT', properties: { from: { type: 'STRING', description: 'YYYY-MM-DD' }, to: { type: 'STRING', description: 'YYYY-MM-DD' } } },
  async run(db, a) {
    const to = dateArg(a.to, todayMA()); const from = dateArg(a.from, addDays(to, -89));
    if (from > to) throw new ToolError('from must be before to');
    const { data, error } = await db.rpc('marketing_report', { p_from: from, p_to: to });
    if (error) throw error;
    return { data: { ...data, note: data.totals.leads ? 'Conversion = leads created in the period that are now enrolled.' : 'No leads were recorded in this period, so no analysis is possible.' }, rows: data.totals.leads };
  }
};

const leads_followups = {
  roles: ['admin', 'staff'],
  source: 'Leads',
  description: 'Open leads (new, contacted, trial) that need a follow-up: overdue, due today, or with no follow-up date set. Use for "who should we call today?".',
  parameters: { type: 'OBJECT', properties: { limit: { type: 'INTEGER', description: 'max rows, default 20, max 40' } } },
  async run(db, a) {
    const limit = intArg(a.limit, 20, 1, 40); const today = todayMA();
    const { rows } = await all(() => db.from('leads').select('full_name,phone,language,level,source,status,next_follow_up,created_at,notes').in('status', ['new', 'contacted', 'trial']).order('next_follow_up', { ascending: true, nullsFirst: false }));
    const mk = (r) => ({ name: r.full_name, phone: r.phone, interest: [r.language, r.level].filter(Boolean).join(' ') || null, source: r.source, status: r.status, follow_up: r.next_follow_up, days_since_created: Math.floor((Date.parse(today) - Date.parse(r.created_at.slice(0, 10))) / 86400000), notes: r.notes ? String(r.notes).slice(0, 120) : null });
    const overdue = rows.filter((r) => r.next_follow_up && r.next_follow_up < today);
    const dueToday = rows.filter((r) => r.next_follow_up === today);
    const noDate = rows.filter((r) => !r.next_follow_up);
    return { data: {
      open_leads_total: rows.length, overdue_count: overdue.length, due_today_count: dueToday.length, no_follow_up_date_count: noDate.length,
      overdue: overdue.slice(0, limit).map(mk), due_today: dueToday.slice(0, limit).map(mk), no_follow_up_date: noDate.slice(0, 10).map(mk)
    }, rows: rows.length };
  }
};

const tasks_report = {
  roles: ['admin', 'staff'],
  source: 'Staff tasks',
  description: 'Staff to-do list: open tasks with owner, priority and due date, overdue tasks, and tasks done recently. Also equipment that needs repair or a check.',
  parameters: { type: 'OBJECT', properties: { owner: { type: 'STRING', description: 'part of the owner name' } } },
  async run(db, a) {
    const today = todayMA(); const owner = textArg(a.owner).toLowerCase();
    const [t, eq] = await Promise.all([
      all(() => db.from('tasks').select('title,owner,due_date,priority,status,done_at,details').order('due_date', { ascending: true, nullsFirst: false })),
      all(() => db.from('equipment_items').select('name,room,quantity,condition,next_check'))
    ]);
    const rows = t.rows.filter((r) => !owner || (r.owner || '').toLowerCase().includes(owner));
    const open = rows.filter((r) => r.status === 'open');
    const mk = (r) => ({ title: r.title, owner: r.owner, due: r.due_date, priority: r.priority, details: r.details ? String(r.details).slice(0, 120) : null });
    const since = addDays(today, -14);
    return { data: {
      open_count: open.length, overdue: limited(open.filter((r) => r.due_date && r.due_date < today).map(mk), 20), open: limited(open.map(mk), 30),
      done_last_14_days: rows.filter((r) => r.status === 'done' && r.done_at && r.done_at.slice(0, 10) >= since).length,
      equipment_needing_attention: eq.rows.filter((e) => e.condition === 'needs_repair' || e.condition === 'broken' || (e.next_check && e.next_check <= today)).map((e) => ({ item: e.name, room: e.room, quantity: e.quantity, condition: e.condition, next_check: e.next_check }))
    }, rows: rows.length };
  }
};

const finance_report = {
  roles: ['admin'],
  source: 'Payments, Expenses',
  description: 'ADMIN ONLY. Money in vs money out per month (cash basis: payments received vs expenses paid), profit, and expenses by category for a month. Also teacher payroll for the month: hours taught, amount due and whether paid. Use for "what was our profit last month?", "how much do we owe teachers?".',
  parameters: { type: 'OBJECT', properties: { month: { type: 'STRING', description: 'YYYY-MM for the breakdown and payroll, default current month' }, months: { type: 'INTEGER', description: 'months of history, default 6, max 24' } } },
  async run(db, a) {
    const cur = todayMA().slice(0, 7);
    const month = a.month ? String(a.month) : cur;
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new ToolError('invalid_month: use YYYY-MM');
    const months = intArg(a.months, 6, 1, 24);
    const first = month + '-01'; const [y, m] = month.split('-').map(Number); const last = new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
    const [hist, br, pay] = await Promise.all([db.rpc('finance_monthly', { p_months: months }), db.rpc('finance_breakdown', { p_from: first, p_to: last }), db.rpc('payroll_overview', { p_month: first })]);
    for (const r of [hist, br, pay]) if (r.error) throw r.error;
    const num = (v) => Math.round(Number(v) * 100) / 100;
    const sel = hist.data.find((r) => r.month.slice(0, 7) === month);
    return { data: {
      note: 'Cash basis: income = payments received in the month; expenses = amounts recorded as spent in the month.',
      history: hist.data.map((r) => ({ month: r.month.slice(0, 7), income: num(r.income), expenses: num(r.expenses), profit: num(r.profit) })),
      month, month_totals: sel ? { income: num(sel.income), expenses: num(sel.expenses), profit: num(sel.profit) } : 'month is outside the history window',
      expenses_by_category: br.data.map((r) => ({ category: r.category, total: num(r.total) })),
      payroll: pay.data.filter((r) => Number(r.lessons) > 0 || r.paid).map((r) => ({ teacher: r.full_name, lessons_logged: r.lessons, hours: num(r.hours), hourly_rate: num(r.hourly_rate), amount_due: num(r.amount), paid: r.paid })),
      payroll_note: 'Hours come from lessons logged in the Lessons page; unlogged lessons are not counted.'
    }, rows: hist.data.length };
  }
};

export const TOOLS = { find_students, get_student_profile, list_classes, payments_summary, unpaid_students, attendance_report, exam_results_report, lessons_report, exercise_status, registrations_trend, marketing_report, leads_followups, tasks_report, finance_report };

export const toolsFor = (role) => Object.entries(TOOLS).filter(([, t]) => t.roles.includes(role)).map(([name, t]) => ({ name, ...t }));

/** Gemini function declarations for a role */
export const declarationsFor = (role) => toolsFor(role).map((t) => ({ name: t.name, description: t.description, parameters: t.parameters }));
