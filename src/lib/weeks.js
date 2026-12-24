const pad = (n) => String(n).padStart(2, '0');

/** Monday of the week (YYYY-MM-DD), offset 0 = this week, 1 = next week */
export function weekStartFor(offset = 0, now = new Date()) {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7) + offset * 7);
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
}
