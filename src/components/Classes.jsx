import { useEffect, useMemo, useState } from 'react';
import { Plus, Pencil, Trash2, Lock, Unlock, Users, Clock, MapPin, X } from 'lucide-react';
import { supabase } from '../lib/supabase';

const SUBJECTS = ['English', 'French', 'IT & AI', 'Math', 'Physics', 'SVT'];
const ROOMS = ['Room 1', 'Room 2', 'Room 3', 'Room 4'];
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const SLOTS = [
  { label: '18:30 – 20:00', start_time: '18:30', end_time: '20:00' },
  { label: '20:00 – 21:30', start_time: '20:00', end_time: '21:30' },
];

const EMPTY_FORM = {
  title: '',
  subject: 'English',
  level: 'A1',
  room: 'Room 1',
  teacher: '',
  day_of_week: 'Monday',
  start_time: '18:30',
  end_time: '20:00',
  capacity: 12,
  monthly_fee_mad: 350,
  is_open: true,
};

export default function Classes() {
  const [classes, setClasses] = useState([]);
  const [roster, setRoster] = useState([]);
  const [activeRosterClass, setActiveRosterClass] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('All');
  const [query, setQuery] = useState('');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState(null);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);

  async function loadClasses() {
    setLoading(true);
    setError('');
    const { data, error: err } = await supabase
      .from('timetable_sessions')
      .select('*')
      .order('day_of_week', { ascending: true })
      .order('start_time', { ascending: true });
    if (err) setError(err.message);
    else setClasses(data || []);
    setLoading(false);
  }

  useEffect(() => {
    loadClasses();
  }, []);

  function openCreate() {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setModalOpen(true);
  }

  function openEdit(cls) {
    setEditingId(cls.id);
    setForm({
      title: cls.title || '',
      subject: cls.subject || 'English',
      level: cls.level || 'A1',
      room: cls.room || 'Room 1',
      teacher: cls.teacher || '',
      day_of_week: cls.day_of_week || 'Monday',
      start_time: cls.start_time || '18:30',
      end_time: cls.end_time || '20:00',
      capacity: cls.capacity ?? 12,
      monthly_fee_mad: cls.monthly_fee_mad ?? 350,
      is_open: Boolean(cls.is_open),
    });
    setModalOpen(true);
  }

  async function handleSave(e) {
    e.preventDefault();
    setSaving(true);
    setError('');
    const payload = {
      title: form.title.trim(),
      subject: form.subject,
      level: form.level.trim(),
      room: form.room,
      teacher: form.teacher.trim() || 'TBD',
      day_of_week: form.day_of_week,
      start_time: form.start_time,
      end_time: form.end_time,
      capacity: Number(form.capacity) || 12,
      monthly_fee_mad: Number(form.monthly_fee_mad) || 0,
      is_open: Boolean(form.is_open),
    };

    const res = editingId
      ? await supabase.from('timetable_sessions').update(payload).eq('id', editingId)
      : await supabase.from('timetable_sessions').insert([{ ...payload, enrolled: 0 }]);

    if (res.error) setError(res.error.message);
    else {
      setModalOpen(false);
      await loadClasses();
    }
    setSaving(false);
  }

  async function toggleOpen(cls) {
    const { error: err } = await supabase
      .from('timetable_sessions')
      .update({ is_open: !cls.is_open })
      .eq('id', cls.id);
    if (err) setError(err.message);
    else await loadClasses();
  }

  async function handleDelete(id) {
    if (!window.confirm('Delete this class?')) return;
    const { error: err } = await supabase.from('timetable_sessions').delete().eq('id', id);
    if (err) setError(err.message);
    else await loadClasses();
  }

  async function openRoster(cls) {
    setActiveRosterClass(cls);
    setRoster([]);
    const { data, error: err } = await supabase
      .from('students')
      .select('id, full_name, phone, payment_status, balance_mad')
      .eq('session_id', cls.id);
    if (!err) setRoster(data || []);
  }

  const filtered = useMemo(() => {
    return classes.filter((c) => {
      const matchesSubject = subjectFilter === 'All' || c.subject === subjectFilter;
      const q = query.trim().toLowerCase();
      const matchesQuery =
        !q ||
        (c.title || '').toLowerCase().includes(q) ||
        (c.teacher || '').toLowerCase().includes(q) ||
        (c.room || '').toLowerCase().includes(q);
      return matchesSubject && matchesQuery;
    });
  }, [classes, subjectFilter, query]);

  return (
    <div className="p-6 max-w-6xl mx-auto space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-ink">Classes</h1>
          <p className="text-sm text-slate-500">Create, edit, open/close, and inspect rosters for your 4 rooms.</p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white hover:opacity-90"
        >
          <Plus className="w-4 h-4" /> New Class
        </button>
      </div>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {error}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {['All', ...SUBJECTS].map((s) => (
            <button
              type="button"
              key={s}
              onClick={() => setSubjectFilter(s)}
              className={`rounded-full px-3 py-1 text-xs font-medium border ${
                subjectFilter === s ? 'bg-brand text-white border-brand' : 'bg-white text-slate-600 border-line'
              }`}
            >
              {s}
            </button>
          ))}
        </div>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search title, teacher, room..."
          className="rounded-lg border border-line bg-white px-3 py-1.5 text-sm w-64"
        />
      </div>

      {loading ? (
        <p className="text-sm text-slate-500">Loading classes...</p>
      ) : filtered.length === 0 ? (
        <p className="text-sm text-slate-500">No classes match your filter.</p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((cls) => (
            <div key={cls.id} className="rounded-xl border border-line bg-white p-4 shadow-sm flex flex-col justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-start justify-between gap-2">
                  <h2 className="font-semibold text-ink">{cls.title}</h2>
                  <span className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${cls.is_open ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-600'}`}>
                    {cls.is_open ? 'Open' : 'Closed'}
                  </span>
                </div>
                <p className="text-xs text-slate-500">{cls.subject} · {cls.level} · {cls.teacher || 'TBD'}</p>
              </div>

              <div className="space-y-1.5 text-xs text-slate-600">
                <div className="flex items-center gap-2"><Clock className="w-3.5 h-3.5" /> {cls.day_of_week}, {cls.start_time} – {cls.end_time}</div>
                <div className="flex items-center gap-2"><MapPin className="w-3.5 h-3.5" /> {cls.room}</div>
                <div className="flex items-center gap-2"><Users className="w-3.5 h-3.5" /> {cls.enrolled ?? 0} / {cls.capacity} · {cls.monthly_fee_mad} MAD/mo</div>
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-line">
                <button type="button" onClick={() => openRoster(cls)} className="rounded-md border border-line px-2.5 py-1 text-xs hover:bg-slate-50">
                  Roster
                </button>
                <button type="button" onClick={() => openEdit(cls)} className="inline-flex items-center gap-1 rounded-md border border-line px-2.5 py-1 text-xs hover:bg-slate-50">
                  <Pencil className="w-3.5 h-3.5" /> Edit
                </button>
                <button type="button" onClick={() => toggleOpen(cls)} className="inline-flex items-center gap-1 rounded-md border border-line px-2.5 py-1 text-xs hover:bg-slate-50">
                  {cls.is_open ? <><Lock className="w-3.5 h-3.5" /> Close</> : <><Unlock className="w-3.5 h-3.5" /> Open</>}
                </button>
                <button type="button" onClick={() => handleDelete(cls.id)} className="inline-flex items-center gap-1 rounded-md border border-red-200 px-2.5 py-1 text-xs text-red-600 hover:bg-red-50">
                  <Trash2 className="w-3.5 h-3.5" /> Delete
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <form onSubmit={handleSave} className="bg-white rounded-xl border border-line w-full max-w-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-ink">{editingId ? 'Edit Class' : 'New Class'}</h2>
              <button type="button" onClick={() => setModalOpen(false)} aria-label="Close modal">
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input required placeholder="Title" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} className="rounded-lg border border-line px-3 py-2 text-sm sm:col-span-2" />
              <select value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} className="rounded-lg border border-line px-3 py-2 text-sm">
                {SUBJECTS.map((s) => <option key={s}>{s}</option>)}
              </select>
              <input placeholder="Level (A1, B2, Lycée...)" value={form.level} onChange={(e) => setForm({ ...form, level: e.target.value })} className="rounded-lg border border-line px-3 py-2 text-sm" />
              <select value={form.room} onChange={(e) => setForm({ ...form, room: e.target.value })} className="rounded-lg border border-line px-3 py-2 text-sm">
                {ROOMS.map((r) => <option key={r}>{r}</option>)}
              </select>
              <input placeholder="Teacher" value={form.teacher} onChange={(e) => setForm({ ...form, teacher: e.target.value })} className="rounded-lg border border-line px-3 py-2 text-sm" />
              <select value={form.day_of_week} onChange={(e) => setForm({ ...form, day_of_week: e.target.value })} className="rounded-lg border border-line px-3 py-2 text-sm">
                {DAYS.map((d) => <option key={d}>{d}</option>)}
              </select>
              <select
                value={`${form.start_time}-${form.end_time}`}
                onChange={(e) => {
                  const [start_time, end_time] = e.target.value.split('-');
                  setForm({ ...form, start_time, end_time });
                }}
                className="rounded-lg border border-line px-3 py-2 text-sm"
              >
                {SLOTS.map((t) => <option key={t.label} value={`${t.start_time}-${t.end_time}`}>{t.label}</option>)}
              </select>
              <input type="number" min="1" placeholder="Capacity" value={form.capacity} onChange={(e) => setForm({ ...form, capacity: e.target.value })} className="rounded-lg border border-line px-3 py-2 text-sm" />
              <input type="number" min="0" placeholder="Monthly Fee (MAD)" value={form.monthly_fee_mad} onChange={(e) => setForm({ ...form, monthly_fee_mad: e.target.value })} className="rounded-lg border border-line px-3 py-2 text-sm" />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={form.is_open} onChange={(e) => setForm({ ...form, is_open: e.target.checked })} />
              Open for enrollment on /test
            </label>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setModalOpen(false)} className="rounded-lg border border-line px-4 py-2 text-sm">Cancel</button>
              <button type="submit" disabled={saving} className="rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white disabled:opacity-50">
                {saving ? 'Saving...' : 'Save'}
              </button>
            </div>
          </form>
        </div>
      )}

      {activeRosterClass && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-line w-full max-w-lg p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-ink">Roster · {activeRosterClass.title}</h2>
              <button type="button" onClick={() => setActiveRosterClass(null)} className="rounded-md border border-line px-2.5 py-1 text-xs">
                Close Roster
              </button>
            </div>
            {roster.length === 0 ? (
              <p className="text-sm text-slate-500">No students linked to this class yet.</p>
            ) : (
              <ul className="divide-y divide-line text-sm">
                {roster.map((s) => (
                  <li key={s.id} className="py-2 flex items-center justify-between">
                    <div>
                      <p className="font-medium text-ink">{s.full_name}</p>
                      <p className="text-xs text-slate-500">{s.phone || '—'}</p>
                    </div>
                    <span className="text-xs text-slate-600">{s.payment_status || 'pending'} · {s.balance_mad ?? 0} MAD</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
