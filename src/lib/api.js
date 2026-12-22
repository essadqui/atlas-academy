/**
 * Calls the serverless grader. The Gemini key lives ONLY on the server
 * (api/grade-placement.js) – nothing secret is shipped to the browser.
 */
export async function gradePlacement(payload, timeoutMs = 25000) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch('/api/grade-placement', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: ctrl.signal
    });
    if (!res.ok) throw new Error('grader_' + res.status);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}
