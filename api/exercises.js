/**
 * POST /api/exercises   (staff only – Authorization: Bearer <Supabase access token>)
 *   { action: 'status' }
 *   { action: 'generate', course: { courseTitle, track, level }, weekStart, overwrite? }
 *   { action: 'send', exerciseId }
 */
import { wrap, parseBody, HttpError, isDbError } from './_lib/http.js';
import { adminClient, assertDatabase } from './_lib/supabase.js';
import { requireStaff } from './_lib/auth.js';
import { geminiConfigured } from './_lib/gemini.js';
import { whatsappConfigured } from './_lib/whatsapp.js';
import { loadCourses, generateForCourse, sendExercise, courseKey } from './_lib/exercises.js';

const WEEK = /^\d{4}-\d{2}-\d{2}$/;

export default wrap(async (req, res) => {
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); throw new HttpError(405, 'method_not_allowed'); }
  const db = adminClient();
  const who = await requireStaff(req, db);
  const body = parseBody(req);

  // A teacher account may only work on the courses of the classes they teach.
  let teacher = null;
  if (who.role === 'teacher') {
    const { data: tr, error: te } = who.teacherId ? await db.from('teachers').select('full_name').eq('id', who.teacherId).maybeSingle() : { data: null, error: null };
    if (te) throw te;
    if (!tr) throw new HttpError(403, 'forbidden');
    teacher = tr.full_name;
  }

  if (body.action === 'status') {
    return res.status(200).json({ whatsapp: whatsappConfigured(), gemini: geminiConfigured(), cron: Boolean(process.env.CRON_SECRET) });
  }

  if (body.action === 'generate') {
    if (!geminiConfigured()) throw new HttpError(400, 'gemini_not_configured');
    await assertDatabase(db);
    const c = body.course || {};
    if (!WEEK.test(String(body.weekStart))) throw new HttpError(400, 'invalid_week');
    const courses = await loadCourses(db, { teacher });
    const course = courses.find((x) => x.key === courseKey(c.track, c.level || null, c.courseTitle));
    if (!course) throw new HttpError(404, 'course_not_found');
    try {
      const { exercise } = await generateForCourse(db, course, body.weekStart, { overwrite: Boolean(body.overwrite), topic: typeof body.topic === 'string' ? body.topic : '' });
      return res.status(200).json({ exercise });
    } catch (e) {
      if (e instanceof HttpError || isDbError(e)) throw e;
      const m = String(e?.message || '');
      console.error('generate failed', m);
      let reason = 'gemini_failed';
      if (/gemini_http_(400|401|403)/.test(m) && /API key|API_KEY|permission|PERMISSION/i.test(m)) reason = 'gemini_key_invalid';
      else if (/gemini_http_(401|403)/.test(m)) reason = 'gemini_key_invalid';
      else if (/gemini_http_429/.test(m)) reason = 'gemini_quota';
      else if (/gemini_http_5\d\d/.test(m)) reason = 'gemini_unavailable';
      else if (e?.name === 'AbortError') reason = 'gemini_timeout';
      throw new HttpError(502, 'generation_failed', { reason, detail: m.replace(/key=[^\s&]+/gi, 'key=…').slice(0, 220) });
    }
  }

  if (body.action === 'send') {
    await assertDatabase(db);
    const { data: ex, error } = await db.from('exercises').select('*').eq('id', String(body.exerciseId || '')).maybeSingle();
    if (error || !ex) throw new HttpError(404, 'exercise_not_found');
    if (teacher) {
      const own = await loadCourses(db, { teacher });
      if (!own.some((c) => c.key === courseKey(ex.track, ex.level || null, ex.course_title))) throw new HttpError(403, 'forbidden');
    }
    return res.status(200).json(await sendExercise(db, ex));
  }

  throw new HttpError(400, 'invalid_action');
});
