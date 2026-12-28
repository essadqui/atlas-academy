/**
 * POST /api/student-password – a signed-in student changes their own password.
 * Header: Authorization: Bearer <token>. Body: { studentId?, current, next }
 */
import { adminClient } from './_lib/supabase.js';
import { HttpError, parseBody, wrap } from './_lib/http.js';
import { readSession } from './_lib/studentSession.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default wrap(async (req, res) => {
  if (req.method !== 'POST') throw new HttpError(405, 'method_not_allowed');
  const who = readSession(req);
  const body = parseBody(req);
  const current = String(body.current || ''); const next = String(body.next || '');
  if (current.length < 4 || current.length > 64 || next.length < 1 || next.length > 64) throw new HttpError(400, 'invalid_input');
  const db = adminClient();
  let id = who.sid;
  if (!id) {                       // phone-code session: the student must be one of that number's students
    const { data, error } = await db.rpc('students_of_phone', { p_key: who.k });
    if (error) throw error;
    if (!UUID.test(String(body.studentId || '')) || !(data || []).some((s) => s.id === body.studentId)) throw new HttpError(403, 'forbidden');
    id = body.studentId;
  }
  const { data, error } = await db.rpc('student_change_password', { p_student: id, p_current: current, p_new: next });
  if (error) throw error;
  if (data?.status === 'locked') throw new HttpError(429, 'too_many_requests');
  if (data?.status === 'wrong') throw new HttpError(403, 'wrong_password');
  if (data?.status === 'weak') throw new HttpError(400, 'weak_password');
  return res.status(200).json({ ok: true });
});
