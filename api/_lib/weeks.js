/**
 * Monday of the week (YYYY-MM-DD) in Morocco time (UTC+1; off by one hour during Ramadan, which never
 * matters for a week boundary). weeksAhead = 1 gives the upcoming Monday.
 */
export function weekStartFor(now = new Date(), weeksAhead = 0) {
  const local = new Date(now.getTime() + 60 * 60000);
  const sinceMonday = (local.getUTCDay() + 6) % 7;
  const monday = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - sinceMonday + weeksAhead * 7));
  return monday.toISOString().slice(0, 10);
}
