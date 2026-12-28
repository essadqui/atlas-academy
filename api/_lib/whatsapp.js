const GRAPH = 'https://graph.facebook.com/v21.0';

export const whatsappConfigured = () => Boolean(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_ID);

const clean = (s, max = 60) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, max);

/**
 * Sends the approved WhatsApp *template* (business-initiated messages must use a template).
 * Template body: {{1}} = student first name, {{2}} = course. Button 0 is a URL button ending in {{1}} = private token.
 */
export async function sendWeeklyExercise({ to, name, course, token }) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetch(`${GRAPH}/${process.env.WHATSAPP_PHONE_ID}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to,
        type: 'template',
        template: {
          name: process.env.WHATSAPP_TEMPLATE || 'weekly_exercise',
          language: { code: process.env.WHATSAPP_TEMPLATE_LANG || 'fr' },
          components: [
            { type: 'body', parameters: [{ type: 'text', text: clean(name, 40) || '—' }, { type: 'text', text: clean(course) }] },
            { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: token }] }
          ]
        }
      }),
      signal: ctrl.signal
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(String(json?.error?.message || 'whatsapp_http_' + res.status).slice(0, 300));
    return { id: json?.messages?.[0]?.id || null };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Sends the student login code with an approved WhatsApp *authentication* template.
 * Template body: {{1}} = the 6-digit code. Button 0 = "copy code" (URL-type button parameter = the same code).
 */
export async function sendLoginCode({ to, code }) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  try {
    const res = await fetch(`${GRAPH}/${process.env.WHATSAPP_PHONE_ID}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to,
        type: 'template',
        template: {
          name: process.env.WHATSAPP_OTP_TEMPLATE || 'student_login_code',
          language: { code: process.env.WHATSAPP_OTP_LANG || 'fr' },
          components: [
            { type: 'body', parameters: [{ type: 'text', text: code }] },
            { type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: code }] }
          ]
        }
      }),
      signal: ctrl.signal
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(String(json?.error?.message || 'whatsapp_http_' + res.status).slice(0, 300));
    return { id: json?.messages?.[0]?.id || null };
  } finally {
    clearTimeout(timer);
  }
}
