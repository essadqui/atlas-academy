/**
 * POST /api/student-login – a student signs in with their phone number.
 *   { name, password } -> name + password login        -> { token, students }
 *   { phone }        -> sends a 6-digit code on WhatsApp   -> { sent: true }
 *   { phone, code }  -> checks the code                    -> { token, students: [{ id, full_name }] }
 * It never says whether a number is registered. Codes live 10 minutes, allow 5 tries, 3 codes per 15 minutes per number.
 */
import { adminClient } from './_lib/supabase.js';
import { HttpError, parseBody, wrap } from './_lib/http.js';
import { toWhatsAppNumber } from './_lib/phone.js';
import { whatsappConfigured, sendLoginCode } from './_lib/whatsapp.js';
import { phoneKey, newCode, codeHash, signSession } from './_lib/studentSession.js';

const PHONE = /^\+?[0-9 ()-]{8,20}$/;

export default wrap(async (req, res) => {
  if (req.method !== 'POST') throw new HttpError(405, 'method_not_allowed');
  const body = parseBody(req);

  // name + password (the first page)
  if (body.name !== undefined) {
    const name = String(body.name || '').trim();
    const password = String(body.password || '');
    if (name.length < 2 || name.length > 100 || password.length < 4 || password.length > 64) throw new HttpError(401, 'wrong_login');
    const { data, error } = await adminClient().rpc('student_password_login', { p_name: name, p_password: password });
    if (error) throw error;
    if (data?.status === 'locked') throw new HttpError(429, 'too_many_requests');
    if (data?.status !== 'ok') throw new HttpError(401, 'wrong_login');
    return res.status(200).json({ token: signSession({ sid: data.id }), students: [{ id: data.id, full_name: data.full_name }] });
  }

  const phone = String(body.phone || '').trim();
  if (!PHONE.test(phone)) throw new HttpError(400, 'invalid_phone');
  const key = phoneKey(phone);
  if (key.length !== 9) throw new HttpError(400, 'invalid_phone');
  const db = adminClient();

  if (body.code === undefined) {
    if (!whatsappConfigured()) throw new HttpError(503, 'whatsapp_not_configured');
    const code = newCode();
    const { data, error } = await db.rpc('student_otp_create', { p_phone: phone, p_hash: codeHash(key, code) });
    if (error) throw error;
    if (data.status === 'rate' || data.status === 'busy') throw new HttpError(429, 'too_many_requests');
    if (data.status === 'invalid') throw new HttpError(400, 'invalid_phone');
    if (data.status === 'ok') {
      const to = toWhatsAppNumber(phone);
      try { await sendLoginCode({ to, code }); } catch (e) { console.error('login code not sent', String(e?.message || e).slice(0, 200)); throw new HttpError(502, 'send_failed'); }
    }
    return res.status(200).json({ sent: true });      // same answer for unknown numbers
  }

  const code = String(body.code || '').trim();
  if (!/^\d{6}$/.test(code)) throw new HttpError(400, 'invalid_code');
  const { data, error } = await db.rpc('student_otp_verify', { p_phone: phone, p_hash: codeHash(key, code) });
  if (error) throw error;
  if (!data?.ok) throw new HttpError(401, 'wrong_code');
  const { data: students, error: e2 } = await db.rpc('students_of_phone', { p_key: key });
  if (e2) throw e2;
  return res.status(200).json({ token: signSession(key), students: students || [] });
});
