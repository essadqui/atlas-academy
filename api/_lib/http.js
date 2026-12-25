export class HttpError extends Error {
  constructor(status, code, extra = {}) { super(code); this.status = status; this.code = code; this.extra = extra; }
}

export function parseBody(req) {
  let b = req.body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch { b = null; } }
  return b && typeof b === 'object' ? b : {};
}

/** True for errors returned by Supabase/PostgREST (they carry code, details and hint) */
export function isDbError(e) {
  return Boolean(e && typeof e === 'object' && (e.name === 'PostgrestError' || ('details' in e && 'hint' in e)));
}

/** Wraps a handler: no-store caching, JSON errors, never leaks stack traces */
export function wrap(handler) {
  return async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      await handler(req, res);
    } catch (e) {
      if (e instanceof HttpError) return res.status(e.status).json({ error: e.code, ...e.extra });
      if (isDbError(e)) {
        console.error('database error', e.code, e.message);
        const missing = e.code === '42P01' || e.code === 'PGRST205' || e.code === '42883' || e.code === 'PGRST202';
        return res.status(500).json({ error: missing ? 'migration_missing' : 'database_error', detail: [e.code, e.message].filter(Boolean).join(': ').slice(0, 220) });
      }
      console.error(e?.stack || e);
      return res.status(500).json({ error: 'internal_error' });
    }
  };
}

/** Runs fn over items with limited concurrency; failures come back as { error } instead of throwing */
export async function pool(items, size, fn) {
  const out = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      try { out[idx] = await fn(items[idx], idx); } catch (error) { out[idx] = { error }; }
    }
  }));
  return out;
}
