/**
 * POST /api/assistant   (signed-in staff or teacher – Authorization: Bearer <Supabase access token>)
 *   { message, conversationId? }  ->  { conversationId, title, reply, sources }
 * Read-only. Runs with the caller's own Supabase permissions (no service key).
 */
import { createClient } from '@supabase/supabase-js';
import { wrap, parseBody, HttpError, isDbError } from './_lib/http.js';
import { geminiConfigured } from './_lib/gemini.js';
import { runAssistant, geminiReason } from './_lib/assistant.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAILY_LIMIT = Number(process.env.ASSISTANT_DAILY_LIMIT) || 60;

function userClient(token) {
  const url = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
  const key = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;
  if (!url || !key) throw new HttpError(500, 'server_not_configured');
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: 'Bearer ' + token } } });
}

export default wrap(async (req, res) => {
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); throw new HttpError(405, 'method_not_allowed'); }
  if (!geminiConfigured()) throw new HttpError(400, 'gemini_not_configured');

  const header = String(req.headers.authorization || '');
  const token = header.startsWith('Bearer ') ? header.slice(7) : '';
  if (!token) throw new HttpError(401, 'unauthorized');
  const db = userClient(token);
  const { data: u, error: ue } = await db.auth.getUser(token);
  if (ue || !u?.user) throw new HttpError(401, 'unauthorized');
  const userId = u.user.id;

  const { data: me, error: me_e } = await db.from('staff').select('role').eq('user_id', userId).maybeSingle();
  if (me_e) throw me_e;
  if (!me) throw new HttpError(403, 'forbidden');
  const role = me.role;

  const body = parseBody(req);
  const message = String(body.message || '').trim();
  if (!message || message.length > 1500) throw new HttpError(400, 'invalid_message');

  // daily cap per user (counts the user's own messages of the last 24 h)
  const since = new Date(Date.now() - 86400000).toISOString();
  const { count, error: ce } = await db.from('ai_messages').select('id', { count: 'exact', head: true }).eq('role', 'user').gte('created_at', since);
  if (ce) throw ce;
  if ((count || 0) >= DAILY_LIMIT) throw new HttpError(429, 'daily_limit', { limit: DAILY_LIMIT });

  let teacherName = null;
  if (role === 'teacher') {
    const { data: tn, error: te } = await db.rpc('my_teacher_name');
    if (te) throw te;
    teacherName = tn;
    if (!teacherName) throw new HttpError(403, 'forbidden');
  }
  const { data: prof } = await db.rpc('get_center_profile');
  const centreName = prof?.[0]?.name || 'Maamoura Language Centre';

  // conversation
  let conversationId = body.conversationId && UUID.test(String(body.conversationId)) ? String(body.conversationId) : null;
  let title = '';
  let history = [];
  if (conversationId) {
    const { data: conv, error: ge } = await db.from('ai_conversations').select('id,title').eq('id', conversationId).maybeSingle();
    if (ge) throw ge;
    if (!conv) throw new HttpError(404, 'conversation_not_found');
    title = conv.title;
    const { data: msgs, error: he } = await db.from('ai_messages').select('role,content').eq('conversation_id', conversationId).order('created_at', { ascending: false }).limit(10);
    if (he) throw he;
    history = msgs.reverse();
  } else {
    title = message.replace(/\s+/g, ' ').slice(0, 80);
    const { data: c, error: ie } = await db.from('ai_conversations').insert({ title }).select('id').single();
    if (ie) throw ie;
    conversationId = c.id;
  }

  const { error: me2 } = await db.from('ai_messages').insert({ conversation_id: conversationId, role: 'user', content: message });
  if (me2) throw me2;

  let result;
  try {
    result = await runAssistant({
      db, role, teacherName, centreName, history, message,
      log: async (e) => { const { error } = await db.from('ai_action_log').insert({ conversation_id: conversationId, tool: e.tool, args: e.args, ok: e.ok, rows_returned: e.rows, error: e.error }); if (error) console.error('action log failed', error.message); }
    });
  } catch (e) {
    if (e instanceof HttpError || isDbError(e)) throw e;
    const m = String(e?.message || '');
    console.error('assistant failed', m);
    throw new HttpError(502, 'assistant_failed', { reason: geminiReason(e), detail: m.replace(/key=[^\s&]+/gi, 'key=…').slice(0, 220), conversationId });
  }
  if (result.incomplete || !result.reply) throw new HttpError(504, 'assistant_timeout', { conversationId });

  const { error: me3 } = await db.from('ai_messages').insert({ conversation_id: conversationId, role: 'assistant', content: result.reply.slice(0, 12000), sources: result.sources });
  if (me3) throw me3;
  await db.from('ai_conversations').update({ updated_at: new Date().toISOString() }).eq('id', conversationId);

  res.status(200).json({ conversationId, title, reply: result.reply, sources: result.sources });
});
