import { createHmac, createHash, timingSafeEqual, randomInt } from 'node:crypto';
import { HttpError } from './http.js';

const DAYS = 14;

/** Signing key derived from the server-only service key: nothing new to configure, and it never reaches the browser */
function secret() {
  const k = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!k) throw new HttpError(500, 'server_not_configured');
  return createHash('sha256').update('maamoura-student-session:' + k).digest();
}
const b64 = (b) => Buffer.from(b).toString('base64url');

export const phoneKey = (p) => { const d = String(p || '').replace(/\D/g, ''); return d.slice(-9); };
export const newCode = () => String(randomInt(100000, 1000000));
export const codeHash = (key, code) => createHmac('sha256', secret()).update(key + ':' + String(code)).digest('hex');

/** { k: phone key } (phone + code login) or { sid: student id } (name + password login), plus exp, signed with HMAC-SHA256 */
export function signSession(who, now = Date.now()) {
  const claim = typeof who === 'string' ? { k: who } : who;
  const body = b64(JSON.stringify({ ...claim, exp: now + DAYS * 86400000 }));
  return body + '.' + createHmac('sha256', secret()).update(body).digest('base64url');
}
export function readSession(req, now = Date.now()) {
  const h = String(req.headers.authorization || '');
  const tok = h.startsWith('Bearer ') ? h.slice(7) : '';
  const [body, sig] = tok.split('.');
  if (!body || !sig) throw new HttpError(401, 'unauthorized');
  const good = createHmac('sha256', secret()).update(body).digest('base64url');
  const a = Buffer.from(sig), b = Buffer.from(good);
  if (a.length !== b.length || !timingSafeEqual(a, b)) throw new HttpError(401, 'unauthorized');
  let p; try { p = JSON.parse(Buffer.from(body, 'base64url').toString()); } catch { throw new HttpError(401, 'unauthorized'); }
  const okPhone = typeof p?.k === 'string' && /^\d{9}$/.test(p.k);
  const okId = typeof p?.sid === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(p.sid);
  if (!p || (!okPhone && !okId) || !(p.exp > now)) throw new HttpError(401, 'unauthorized');
  return okId ? { sid: p.sid } : { k: p.k };
}
