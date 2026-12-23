import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../lib/supabase';

export default function Reports() {
  const [payments, setPayments] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [students, setStudents] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function load() {
      setLoading(true);
      const [pRes, sRes, stRes] = await Promise.all([
        supabase.from('payments').select('*'),
        supabase.from('timetable_sessions').select('*'),
        supabase.from('students').select('id, full_name, balance_mad, payment_status, created_at'),
      ]);
      setPayments(pRes.data || []);
      setSessions(sRes.data || []);
      setStudents(stRes.data || []);
      setLoading(false);
    }
    load();
  }, []);

  const stats = useMemo(() => {
    const totalRevenue = payments.reduce((sum, p) => sum + Number(p.amount_mad || 0), 0);
    const totalCapacity = sessions.reduce((sum, s) => sum + Number(s.capacity || 0), 0);
    const totalEnrolled = sessions.reduce((sum, s) => sum + Number(s.enrolled || 0), 0);
    const occupancy = totalCapacity > 0 ? Math.round((totalEnrolled / totalCapacity) * 100) : 0;
    const totalOwed = students.reduce((sum, s) => sum + Math.max(0, Number(s.balance_mad || 0)), 0);
    const topDebtors = [...students]
      .filter((s) => Number(s.balance_mad || 0) > 0)
      .sort((a, b) => Number(b.balance_mad || 0) - Number(a.balance_mad || 0))
      .slice(0, 5);

    const bySubject = {};
    for (const s of sessions) {
      const key = s.subject || 'Other';
      bySubject[key] = (bySubject[key] || 0) + Number(s.enrolled || 0);
    }

    return { totalRevenue, occupancy, totalOwed, topDebtors, bySubject };
  }, [payments, sessions, students]);

  if (loading) return <div className="p-6 text-sm text-slate-500">Loading reports...</div>;

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-ink">Reports</h1>
        <p className="text-sm text-slate-500">Revenue, seat occupancy, subject distribution, and top balances owed.</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-xl border border-line bg-white p-4">
          <p className="text-xs text-slate-500">Total Collected</p>
          <p className="text-2xl font-bold text-ink mt-1">{stats.totalRevenue} MAD</p>
        </div>
        <div className="rounded-xl border border-line bg-white p-4">
          <p className="text-xs text-slate-500">Seat Occupancy</p>
          <p className="text-2xl font-bold text-ink mt-1">{stats.occupancy}%</p>
        </div>
        <div className="rounded-xl border border-line bg-white p-4">
          <p className="text-xs text-slate-500">Total Owed</p>
          <p className="text-2xl font-bold text-ink mt-1">{stats.totalOwed} MAD</p>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div className="rounded-xl border border-line bg-white p-5 space-y-3">
          <h2 className="font-semibold text-ink">Enrollment by Subject</h2>
          {Object.entries(stats.bySubject).length === 0 ? (
            <p className="text-sm text-slate-500">No session data.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {Object.entries(stats.bySubject).map(([subject, count]) => (
                <li key={subject} className="flex justify-between">
                  <span>{subject}</span>
                  <span className="font-medium">{count} students</span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-xl border border-line bg-white p-5 space-y-3">
          <h2 className="font-semibold text-ink">Top Outstanding Balances</h2>
          {stats.topDebtors.length === 0 ? (
            <p className="text-sm text-slate-500">No outstanding balances.</p>
          ) : (
            <ul className="space-y-2 text-sm">
              {stats.topDebtors.map((st) => (
                <li key={st.id} className="flex justify-between">
                  <span>{st.full_name}</span>
                  <span className="font-medium text-amber-700">{st.balance_mad} MAD</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
