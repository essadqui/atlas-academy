import { createClient } from '@supabase/supabase-js';
import { HttpError } from './http.js';

/** Server-side client with the service-role key (bypasses RLS). Never import this from the browser. */
export function adminClient() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new HttpError(500, 'server_not_configured');
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

/**
 * Cheap health check of the database connection: tells a wrong service-role key
 * and a missing migration apart from every other failure.
 */
export async function assertDatabase(db) {
  const { error } = await db.from('exercises').select('id', { head: true, count: 'exact' }).limit(1);
  if (!error) return;
  const msg = String(error.message || '');
  if (error.code === '42P01' || error.code === 'PGRST205' || /schema cache|does not exist/i.test(msg)) throw new HttpError(500, 'migration_missing');
  if (/invalid api key|jwt|apikey|unauthorized|not authorized/i.test(msg) || error.code === 'PGRST301' || error.status === 401) throw new HttpError(500, 'server_key_invalid');
  throw new HttpError(500, 'database_error', { detail: [error.code, msg].filter(Boolean).join(': ').slice(0, 220) });
}
