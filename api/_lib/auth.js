import { timingSafeEqual } from 'node:crypto';
import { HttpError } from './http.js';

/** Short, non-secret description of a PostgREST error (code + message) */
export function dbDetail(e) { return [e?.code, e?.message].filter(Boolean).join(': ').slice(0, 220); }

/** Staff endpoints: the caller sends the Supabase access token; it must belong to a row in public.staff */
export async function requireStaff(req, db) {
  const header = String(req.headers.authorization || '');
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) throw new HttpError(401, 'unauthorized');

  // 1) Who is calling? Ask Supabase Auth with the PUBLIC key, so this step never depends on the service key.
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const anon = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  let user = null;
  try {
    const r = await fetch(url + '/auth/v1/user', { headers: { apikey: anon, Authorization: 'Bearer ' + token } });
    if (r.ok) user = await r.json();
  } catch { /* handled below */ }
  if (!user?.id) throw new HttpError(401, 'unauthorized');

  // 2) Is that user in public.staff? This step needs the service key.
  const { data: row, error } = await db.from('staff').select('role,teacher_id').eq('user_id', user.id).maybeSingle();
  if (error) {
    const msg = String(error.message || '');
    if (/invalid api key|jwt|apikey|unauthorized|not authorized/i.test(msg) || error.code === 'PGRST301') throw new HttpError(500, 'server_key_invalid');
    if (error.code === '42P01' || error.code === 'PGRST205') throw new HttpError(500, 'migration_missing');
    throw new HttpError(500, 'database_error', { detail: dbDetail(error) });
  }
  if (!row) throw new HttpError(403, 'forbidden');
  return { user, role: row.role, teacherId: row.teacher_id || null };
}

/** Cron endpoints: Vercel sends "Authorization: Bearer $CRON_SECRET" automatically */
export function requireCron(req) {
  const secret = process.env.CRON_SECRET;
  if (!secret) throw new HttpError(500, 'cron_not_configured');
  const got = Buffer.from(String(req.headers.authorization || ''));
  const want = Buffer.from('Bearer ' + secret);
  if (got.length !== want.length || !timingSafeEqual(got, want)) throw new HttpError(401, 'unauthorized');
}
