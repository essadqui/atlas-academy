/**
 * POST /api/marketing-plan   (signed-in admin or office staff – Authorization: Bearer <Supabase access token>)
 *   { month: 'YYYY-MM', language: 'en'|'fr'|'ar', goal?: string, budget?: number }  ->  { id, title, content }
 * Runs with the caller's own Supabase permissions. Money figures are only read for admins.
 */
import { createClient } from '@supabase/supabase-js';
import { wrap, parseBody, HttpError, isDbError } from './_lib/http.js';
import { geminiConfigured } from './_lib/gemini.js';
import { geminiReason } from './_lib/assistant.js';
import { collectFacts, generatePlan } from './_lib/marketingPlan.js';

const DAILY_LIMIT = Number(process.env.MARKETING_PLAN_DAILY_LIMIT) || 10;

export default wrap(async (req, res) => {
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); throw new HttpError(405, 'method_not_allowed'); }
  if (!geminiConfigured()) throw new HttpError(400, 'gemini_not_configured');

  const header = String(req.headers.authorization || '');
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) throw new HttpError(401, 'unauthorized');
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;
  if (!url || !key) throw new HttpError(500, 'server_not_configured');
  const db = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: 'Bearer ' + token } } });
  const { data: u, error: ue } = await db.auth.getUser(token);
  if (ue || !u?.user) throw new HttpError(401, 'unauthorized');
  const { data: me, error: me_e } = await db.from('staff').select('role').eq('user_id', u.user.id).maybeSingle();
  if (me_e) throw me_e;
  if (!me || !['admin', 'staff'].includes(me.role)) throw new HttpError(403, 'forbidden');

  const body = parseBody(req);
  const month = String(body.month || '');
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new HttpError(400, 'invalid_month');
  const language = ['en', 'fr', 'ar'].includes(body.language) ? body.language : 'en';
  const goal = body.goal ? String(body.goal).replace(/\s+/g, ' ').trim().slice(0, 300) : '';
  let budget = null;
  if (body.budget !== undefined && body.budget !== null && body.budget !== '') {
    budget = Number(body.budget);
    if (!Number.isFinite(budget) || budget < 0 || budget > 10000000) throw new HttpError(400, 'invalid_budget');
  }

  const since = new Date(Date.now() - 86400000).toISOString();
  const { count, error: ce } = await db.from('marketing_plans').select('id', { count: 'exact', head: true }).gte('created_at', since);
  if (ce) throw ce;
  if ((count || 0) >= DAILY_LIMIT) throw new HttpError(429, 'daily_limit', { limit: DAILY_LIMIT });

  let plan; let facts;
  try {
    facts = await collectFacts(db, { isAdmin: me.role === 'admin' });
    plan = await generatePlan({ facts, language, month, goal, budget });
  } catch (e) {
    if (e instanceof HttpError || isDbError(e)) throw e;
    const m = String(e?.message || '');
    console.error('marketing plan failed', m);
    throw new HttpError(502, 'plan_failed', { reason: geminiReason(e), detail: m.replace(/key=[^\s&]+/gi, 'key=…').slice(0, 220) });
  }
  const { data: saved, error: se } = await db.from('marketing_plans')
    .insert({ title: plan.title, period_month: month + '-01', language, content: plan.content, inputs: { goal: goal || null, budget_mad: budget, facts } })
    .select('id').single();
  if (se) throw se;
  res.status(200).json({ id: saved.id, title: plan.title, content: plan.content });
});
