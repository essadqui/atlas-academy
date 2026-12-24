import { timingSafeEqual } from 'node:crypto';
import { HttpError } from './http.js';

/** Staff endpoints: the caller sends the Supabase access token; it must belong to a row in public.staff */
export async function requireStaff(req, db) {
  const header = String(req.headers.authorization || '');
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) throw new HttpError(401, 'unauthorized');
  const { data, error } = await db.auth.getUser(token);
  if (error || !data?.user) throw new HttpError(401, 'unauthorized');
  const { data: row } = await db.from('staff').select('role').eq('user_id', data.user.id).maybeSingle();
  if (!row) throw new HttpError(403, 'forbidden');
  return { user: data.user, role: row.role };
}

/** Cron endpoints: Vercel sends "Authorization: Bearer $CRON_SECRET" automatically */
export function requireCron(req) {
  const secret = process.env.CRON_SECRET;
  if (!secret) throw new HttpError(500, 'cron_not_configured');
  const got = Buffer.from(String(req.headers.authorization || ''));
  const want = Buffer.from('Bearer ' + secret);
  if (got.length !== want.length || !timingSafeEqual(got, want)) throw new HttpError(401, 'unauthorized');
}
