const sum = (a, f) => a.reduce((x, y) => x + f(y), 0);
const inR = (d, a, b) => { const x = new Date(d); return x >= a && x < b; };

/** Aggregates raw rows into everything the Reports page shows, for the last `n` months */
export function computeReports({ students, payments, sessions }, n, now = new Date()) {
  const y = now.getFullYear();
  const m = now.getMonth();
  const start = new Date(y, m - (n - 1), 1);
  const end = new Date(y, m + 1, 1);

  const months = [];
  const revenue = [];
  const expected = [];
  const registrations = [];
  for (let i = n - 1; i >= 0; i--) {
    const a = new Date(y, m - i, 1);
    const b = new Date(y, m - i + 1, 1);
    months.push(a);
    revenue.push(sum(payments.filter((p) => inR(p.paid_at, a, b)), (p) => Number(p.amount)));
    expected.push(sum(students.filter((s) => s.due_date && inR(s.due_date + 'T00:00:00', a, b)), (s) => Number(s.tuition_fee)));
    registrations.push(students.filter((s) => inR(s.registered_at, a, b)).length);
  }

  const inPeriod = payments.filter((p) => inR(p.paid_at, start, end));
  const collected = sum(revenue, (v) => v);
  const expectedTotal = sum(expected, (v) => v);

  const langMap = new Map();
  inPeriod.forEach((p) => { const k = p.students?.language || 'Other'; langMap.set(k, (langMap.get(k) || 0) + Number(p.amount)); });
  const byLanguage = [...langMap.entries()].map(([key, amount]) => ({ key, amount })).sort((a, b) => b.amount - a.amount);

  const occMap = new Map();
  sessions.forEach((s) => { const o = occMap.get(s.track) || { cap: 0, enrolled: 0 }; o.cap += s.cap; o.enrolled += s.enrolled; occMap.set(s.track, o); });
  const occupancy = [...occMap.entries()].map(([key, o]) => ({ key, ...o, pct: o.cap ? (o.enrolled / o.cap) * 100 : 0 })).sort((a, b) => b.pct - a.pct);
  const capTotal = sum(sessions, (s) => s.cap);
  const enrolledTotal = sum(sessions, (s) => s.enrolled);

  const active = students.filter((s) => s.status !== 'inactive');
  const statusCounts = { Paid: 0, Partial: 0, Pending: 0, Overdue: 0 };
  active.forEach((s) => { statusCounts[s.payment_status] += 1; });
  const debtors = active
    .map((s) => ({ ...s, balance: Math.max(0, Number(s.tuition_fee) - Number(s.paid)) }))
    .filter((s) => s.balance > 0)
    .sort((a, b) => b.balance - a.balance)
    .slice(0, 8);

  return {
    months, revenue, expected, registrations, byLanguage, occupancy, statusCounts, debtors, activeCount: active.length,
    collected, expectedTotal,
    rate: expectedTotal > 0 ? (collected / expectedTotal) * 100 : null,
    newStudents: sum(registrations, (v) => v),
    occupancyPct: capTotal ? (enrolledTotal / capTotal) * 100 : 0
  };
}
