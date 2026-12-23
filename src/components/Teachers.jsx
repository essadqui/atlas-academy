import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

export default function Teachers() {
  const [teachers, setTeachers] = useState([]);
  const [sessions, setSessions] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    async function load() {
      setLoading(true);
      const [tRes, sRes] = await Promise.all([
        supabase.from('teachers').select('*').order('full_name', { ascending: true }),
        supabase.from('timetable_sessions').select('id, title, teacher, subject, day_of_week, start_time, end_time'),
      ]);
      if (tRes.error) setError(tRes.error.message);
      setTeachers(tRes.data || []);
      setSessions(sRes.data || []);
      setLoading(false);
    }
    load();
  }, []);

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-ink">Teachers</h1>
        <p className="text-sm text-slate-500">Faculty roster and assigned evening sessions.</p>
      </div>
      {error && <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">{error}</div>}
      {loading ? (
        <p className="text-sm text-slate-500">Loading teachers...</p>
      ) : teachers.length === 0 ? (
        <div className="rounded-xl border border-line bg-white p-5 text-sm text-slate-600 space-y-2">
          <p className="font-medium text-ink">No rows in `public.teachers` yet.</p>
          <p>Assigned names from sessions: {[...new Set(sessions.map((s) => s.teacher).filter(Boolean))].join(', ') || 'None'}.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {teachers.map((t) => {
            const assigned = sessions.filter((s) => s.teacher === t.full_name);
            return (
              <div key={t.id} className="rounded-xl border border-line bg-white p-4 space-y-2">
                <h2 className="font-semibold text-ink">{t.full_name}</h2>
                <p className="text-xs text-slate-500">{t.specialty || t.subject || 'General'} · {t.phone || '—'}</p>
                <p className="text-xs text-slate-600">Assigned classes: {assigned.length}</p>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
