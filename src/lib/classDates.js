const iso = (d) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');

/** The last `n` dates (newest first) on which a class with weekday `day` (0 = Monday) took place, today included */
export function classDates(day, n = 10) {
  const out = [];
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  for (let i = 0; out.length < n && i < 120; i++) {
    if ((d.getDay() + 6) % 7 === day) out.push(iso(d));
    d.setDate(d.getDate() - 1);
  }
  return out;
}
