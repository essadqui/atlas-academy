/** Vercel Cron – Monday morning: sends every APPROVED exercise of this week on WhatsApp. */
import { wrap } from './_lib/http.js';
import { adminClient, assertDatabase } from './_lib/supabase.js';
import { requireCron } from './_lib/auth.js';
import { sendApprovedForWeek } from './_lib/exercises.js';
import { weekStartFor } from './_lib/weeks.js';

export default wrap(async (req, res) => {
  requireCron(req);
  const db = adminClient();
  await assertDatabase(db);
  const result = await sendApprovedForWeek(db, weekStartFor(new Date(), 0));
  console.log('cron-send', JSON.stringify(result));
  res.status(200).json(result);
});
