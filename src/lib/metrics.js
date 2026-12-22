const sum = (a, f) => a.reduce((x, y) => x + f(y), 0);
const growth = (cur, prev) => (prev > 0 ? ((cur - prev) / prev) * 100 : cur > 0 ? 100 : 0);
const dueDate = (s) => (s.due_date ? new Date(s.due_date + 'T00:00:00') : null);

/** Turns raw rows into the KPI cards + six-month chart series */
export function computeMetrics({ students, payments, sessions }, now = new Date()) {
  const y = now.getFullYear();
  const m = now.getMonth();
  const monthStart = new Date(y, m, 1);
  const prevStart = new Date(y, m - 1, 1);
  const nextStart = new Date(y, m + 1, 1);
  const within = (d, a, b) => { const x = new Date(d); return x >= a && x < b; };

  const active = students.filter((s) => s.status !== 'inactive');
  const activeBefore = active.filter((s) => new Date(s.registered_at) < monthStart).length;

  const thisMonth = payments.filter((p) => within(p.paid_at, monthStart, nextStart));
  const revThis = sum(thisMonth, (p) => Number(p.amount));
  const revPrev = sum(payments.filter((p) => within(p.paid_at, prevStart, monthStart)), (p) => Number(p.amount));

  const paidThisMonth = new Map();
  thisMonth.forEach((p) => paidThisMonth.set(p.student_id, (paidThisMonth.get(p.student_id) || 0) + Number(p.amount)));
  const owed = (s, paid) => Math.max(0, Number(s.tuition_fee) - paid);
  const pendingNow = sum(students, (s) => owed(s, Number(s.paid)));
  const pendingPrev = sum(
    students.filter((s) => new Date(s.registered_at) < monthStart),
    (s) => owed(s, Number(s.paid) - (paidThisMonth.get(s.id) || 0))
  );

  const cap = sum(sessions, (s) => s.cap);
  const enrolled = sum(sessions, (s) => s.enrolled);
  const newSeats = students.filter((s) => s.session_id && s.status !== 'inactive' && new Date(s.registered_at) >= monthStart).length;
  const occNow = cap ? (enrolled / cap) * 100 : 0;
  const occPrev = cap ? (Math.max(0, enrolled - newSeats) / cap) * 100 : 0;

  const months = [];
  const revenue = [];
  const expected = [];
  for (let i = 5; i >= 0; i--) {
    const a = new Date(y, m - i, 1);
    const b = new Date(y, m - i + 1, 1);
    months.push(a);
    revenue.push(sum(payments.filter((p) => within(p.paid_at, a, b)), (p) => Number(p.amount)));
    expected.push(sum(students.filter((s) => { const d = dueDate(s); return d && d >= a && d < b; }), (s) => Number(s.tuition_fee)));
  }

  return {
    kpis: {
      students: { value: active.length, growth: growth(active.length, activeBefore) },
      revenue: { value: revThis, growth: growth(revThis, revPrev) },
      pending: { value: pendingNow, growth: growth(pendingNow, pendingPrev) },
      occupancy: { value: occNow, growth: growth(occNow, occPrev) }
    },
    chart: { months, revenue, expected }
  };
}
