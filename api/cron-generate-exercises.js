/** Vercel Cron – Sunday evening: creates an AI draft for every course for the coming week. */
import { wrap, HttpError } from './_lib/http.js';
import { adminClient } from './_lib/supabase.js';
import { requireCron } from './_lib/auth.js';
import { geminiConfigured } from './_lib/gemini.js';
import { generateMissing } from './_lib/exercises.js';
import { weekStartFor } from './_lib/weeks.js';

export default wrap(async (req, res) => {
  requireCron(req);
  if (!geminiConfigured()) throw new HttpError(400, 'gemini_not_configured');
  const result = await generateMissing(adminClient(), weekStartFor(new Date(), 1));
  console.log('cron-generate', JSON.stringify(result));
  res.status(200).json(result);
});
