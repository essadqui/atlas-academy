import { createClient } from '@supabase/supabase-js';
import { HttpError } from './http.js';

/** Server-side client with the service-role key (bypasses RLS). Never import this from the browser. */
export function adminClient() {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new HttpError(500, 'server_not_configured');
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}
