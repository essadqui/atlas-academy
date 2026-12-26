import { HttpError, pool } from './http.js';
import { generateExerciseContent } from './gemini.js';
import { sendWeeklyExercise, whatsappConfigured } from './whatsapp.js';
import { toWhatsAppNumber } from './phone.js';

const MAX_ATTEMPTS = 5;
export const courseKey = (track, level, title) => [track, level || '', title].join('|');

/** A course = every class with the same track + level + title; its students = all active students of those classes */
export async function loadCourses(db, { teacher = null } = {}) {
  let sq = db.from('timetable_sessions').select('id,title,track,level');
  if (teacher) sq = sq.eq('teacher', teacher);   // a teacher only gets the courses of their own classes
  const [s, st] = await Promise.all([
    sq,
    db.from('students').select('id,full_name,phone,session_id,status').not('session_id', 'is', null).neq('status', 'inactive')
  ]);
  if (s.error) throw s.error;
  if (st.error) throw st.error;
  const map = new Map();
  s.data.forEach((x) => {
    const k = courseKey(x.track, x.level, x.title);
    if (!map.has(k)) map.set(k, { key: k, courseTitle: x.title, track: x.track, level: x.level || null, sessionIds: [], students: [] });
    map.get(k).sessionIds.push(x.id);
  });
  st.data.forEach((stu) => {
    for (const c of map.values()) if (c.sessionIds.includes(stu.session_id)) { c.students.push(stu); break; }
  });
  return [...map.values()].filter((c) => c.students.length > 0);
}

async function findExercise(db, c, weekStart) {
  let q = db.from('exercises').select('*').eq('week_start', weekStart).eq('course_title', c.courseTitle).eq('track', c.track);
  q = c.level ? q.eq('level', c.level) : q.is('level', null);
  const { data, error } = await q.maybeSingle();
  if (error) throw error;
  return data;
}

/** Creates (or, with overwrite, refreshes) the AI draft for one course and week */
export async function generateForCourse(db, course, weekStart, { overwrite = false, topic = '' } = {}) {
  const existing = await findExercise(db, course, weekStart);
  if (existing && existing.status !== 'draft') throw new HttpError(409, 'exists');
  if (existing && !overwrite) return { exercise: existing, created: false };

  const prev = await db.from('exercises').select('title').eq('course_title', course.courseTitle).eq('track', course.track)
    .order('week_start', { ascending: false }).limit(3);
  // what was actually taught in the last 3 weeks in this course (lesson log); optional – older databases may not have the table yet
  let recentLessons = [];
  if (course.sessionIds?.length) {
    const since = new Date(Date.now() - 21 * 86400000).toISOString().slice(0, 10);
    const ls = await db.from('lesson_logs').select('lesson_date,topic,content,homework').in('session_id', course.sessionIds)
      .gte('lesson_date', since).order('lesson_date', { ascending: false }).limit(8);
    if (!ls.error) recentLessons = ls.data || [];
  }
  const content = await generateExerciseContent({
    track: course.track, level: course.level, courseTitle: course.courseTitle, weekStart,
    previousTitles: (prev.data || []).map((x) => x.title),
    recentLessons,
    topic: String(topic || '').replace(/\s+/g, ' ').trim().slice(0, 300)
  });
  const row = { title: content.title, body: content.body, answer_key: content.answerKey, generated_by: 'ai' };

  if (existing) {
    const { data, error } = await db.from('exercises').update(row).eq('id', existing.id).select().single();
    if (error) throw error;
    return { exercise: data, created: false };
  }
  const { data, error } = await db.from('exercises')
    .insert({ ...row, week_start: weekStart, course_title: course.courseTitle, track: course.track, level: course.level, status: 'draft' })
    .select().single();
  if (error) {
    if (error.code === '23505') return { exercise: await findExercise(db, course, weekStart), created: false };   // another run won the race
    throw error;
  }
  return { exercise: data, created: true };
}

/** Cron: a draft for every course that has students and no exercise yet this week */
export async function generateMissing(db, weekStart, { limit = 20 } = {}) {
  const [courses, have] = await Promise.all([
    loadCourses(db),
    db.from('exercises').select('course_title,track,level').eq('week_start', weekStart)
  ]);
  if (have.error) throw have.error;
  const done = new Set(have.data.map((x) => courseKey(x.track, x.level, x.course_title)));
  const todo = courses.filter((c) => !done.has(c.key));
  const batch = todo.slice(0, limit);
  const results = await pool(batch, 4, (c) => generateForCourse(db, c, weekStart));
  return {
    weekStart, courses: courses.length, alreadyHad: courses.length - todo.length,
    created: results.filter((r) => r?.created).length,
    failed: results.filter((r) => r?.error).length,
    leftForNextRun: todo.length - batch.length
  };
}

/** Sends one approved exercise to every student of the course (idempotent: sent deliveries are skipped) */
export async function sendExercise(db, exercise) {
  if (!['approved', 'sent'].includes(exercise.status)) throw new HttpError(409, 'not_approved');
  if (!whatsappConfigured()) throw new HttpError(400, 'whatsapp_not_configured');

  const courses = await loadCourses(db);
  const course = courses.find((c) => c.key === courseKey(exercise.track, exercise.level, exercise.course_title));
  const students = course ? course.students : [];
  const summary = { total: students.length, sent: 0, failed: 0, alreadySent: 0 };
  if (!students.length) return summary;

  const up = await db.from('exercise_deliveries')
    .upsert(students.map((s) => ({ exercise_id: exercise.id, student_id: s.id })), { onConflict: 'exercise_id,student_id', ignoreDuplicates: true });
  if (up.error) throw up.error;
  const { data: rows, error } = await db.from('exercise_deliveries').select('*').eq('exercise_id', exercise.id).in('student_id', students.map((s) => s.id));
  if (error) throw error;

  const byId = new Map(students.map((s) => [s.id, s]));
  summary.alreadySent = rows.filter((r) => r.status === 'sent').length;
  const todo = rows.filter((r) => r.status !== 'sent' && r.attempts < MAX_ATTEMPTS);

  await pool(todo, 5, async (d) => {
    const stu = byId.get(d.student_id);
    const to = toWhatsAppNumber(stu.phone);
    let patch;
    if (!to) {
      patch = { status: 'failed', attempts: d.attempts + 1, error: 'invalid_phone' };
    } else {
      try {
        const r = await sendWeeklyExercise({ to, name: stu.full_name.split(' ')[0], course: exercise.course_title, token: d.token });
        patch = { status: 'sent', attempts: d.attempts + 1, error: null, wa_message_id: r.id, sent_at: new Date().toISOString() };
      } catch (e) {
        patch = { status: 'failed', attempts: d.attempts + 1, error: String(e.message || e).slice(0, 300) };
      }
    }
    await db.from('exercise_deliveries').update(patch).eq('id', d.id);
    if (patch.status === 'sent') summary.sent += 1; else summary.failed += 1;
  });

  await db.from('exercises').update({ status: 'sent', sent_at: exercise.sent_at || new Date().toISOString() }).eq('id', exercise.id);
  return summary;
}

/** Cron: send every approved exercise of the week */
export async function sendApprovedForWeek(db, weekStart) {
  if (!whatsappConfigured()) throw new HttpError(400, 'whatsapp_not_configured');
  const { data, error } = await db.from('exercises').select('*').eq('week_start', weekStart).eq('status', 'approved');
  if (error) throw error;
  const total = { weekStart, exercises: data.length, sent: 0, failed: 0 };
  for (const ex of data) {
    const r = await sendExercise(db, ex);
    total.sent += r.sent;
    total.failed += r.failed;
  }
  return total;
}
