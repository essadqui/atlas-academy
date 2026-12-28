/**
 * POST /api/student-me – the signed-in student's own progress. Header: Authorization: Bearer <token>
 * Body: { studentId? } (when several children share the phone number). Returns { students, progress }.
 */
import { adminClient } from './_lib/supabase.js';
import { HttpError, parseBody, wrap } from './_lib/http.js';
import { readSession } from './_lib/studentSession.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default wrap(async (req, res) => {
  if (req.method !== 'POST') throw new HttpError(405, 'method_not_allowed');
  const who = readSession(req);
  const body = parseBody(req);
  const db = adminClient();
  let students;
  if (who.sid) {            // signed in with name + password: only that student
    const { data, error } = await db.from('students').select('id, full_name, status').eq('id', who.sid).maybeSingle();
    if (error) throw error;
    if (!data || data.status === 'inactive') throw new HttpError(401, 'unauthorized');
    students = [{ id: data.id, full_name: data.full_name }];
  } else {                  // signed in with phone + code: every student of that number
    const { data, error } = await db.rpc('students_of_phone', { p_key: who.k });
    if (error) throw error;
    students = data;
  }
  if (!students?.length) throw new HttpError(401, 'unauthorized');
  let id = students[0].id;
  if (body.studentId !== undefined) {
    if (!UUID.test(String(body.studentId)) || !students.some((s) => s.id === body.studentId)) throw new HttpError(403, 'forbidden');   // only students of this phone number
    id = body.studentId;
  }
  const { data: progress, error: e2 } = await db.rpc('student_progress_self', { p_student: id });
  if (e2) throw e2;
  return res.status(200).json({ students, progress });
});
