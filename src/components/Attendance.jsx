import { navigate } from '../lib/router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Loader, ClipboardCheck, AlertTriangle, StickyNote } from 'lucide-react';
import { Card, Skeleton, Select } from './ui';
import { useLive } from '../lib/useLive';
import { fetchSessions, attendanceRoster, saveAttendance, attendanceOverview } from '../lib/db';
import { trackLabel, dayName, fmtTime } from '../timetableData';
import { classDates } from '../lib/classDates';
import { useToast } from '../lib/toast';
import { useLang } from '../lib/lang';

const TABLES = ['timetable_sessions', 'students', 'attendance_records'];
const STATES = [['present', 'bg-emerald-600 text-white border-emerald-600', 'hover:border-emerald-300 hover:bg-emerald-50'], ['late', 'bg-amber-500 text-white border-amber-500', 'hover:border-amber-300 hover:bg-amber-50'], ['absent', 'bg-rose-600 text-white border-rose-600', 'hover:border-rose-300 hover:bg-rose-50']];
export default function Attendance() {
  const { t } = useLang();
  const a = t.att;
  const toast = useToast();
  const { data: sessions, loading, error, reload } = useLive(fetchSessions, TABLES);
  const [sid, setSid] = useState('');
  const [date, setDate] = useState('');
  const [rows, setRows] = useState(null);
  const [recorded, setRecorded] = useState({});
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notes, setNotes] = useState({});

  const list = useMemo(() => sessions || [], [sessions]);
  const ses = list.find((s) => s.id === sid) || null;
  const dates = useMemo(() => (ses ? classDates(ses.day) : []), [ses]);

  useEffect(() => { if (!sid && list.length) setSid(list[0].id); }, [list, sid]);
  useEffect(() => { if (ses && !dates.includes(date)) setDate(dates[0] || ''); }, [ses, dates, date]);

  const loadRoster = useCallback(() => {
    if (!sid || !date) return Promise.resolve();
    return attendanceRoster(sid, date).then((r) => { setRows(r.map((x) => ({ ...x }))); setNotes(Object.fromEntries(r.filter((x) => x.note).map((x) => [x.student_id, true]))); setDirty(false); }).catch(() => setRows([]));
  }, [sid, date]);
  useEffect(() => { setRows(null); loadRoster(); }, [loadRoster]);
  useEffect(() => {
    if (!sid) return;
    attendanceOverview(sid).then((o) => setRecorded(Object.fromEntries(o.map((x) => [x.class_date, x])))).catch(() => setRecorded({}));
  }, [sid, busy]);

  const mark = (id, status) => { setDirty(true); setRows((r) => r.map((x) => (x.student_id === id ? { ...x, status: x.status === status ? null : status } : x))); };
  const note = (id, v) => { setDirty(true); setRows((r) => r.map((x) => (x.student_id === id ? { ...x, note: v } : x))); };
  const allPresent = () => { setDirty(true); setRows((r) => r.map((x) => ({ ...x, status: x.status || 'present' }))); };
  const counts = useMemo(() => { const c = { present: 0, late: 0, absent: 0, none: 0 }; (rows || []).forEach((r) => { c[r.status || 'none']++; }); return c; }, [rows]);

  const save = async () => {
    setBusy(true);
    try {
      await saveAttendance(sid, date, rows.map((r) => ({ student_id: r.student_id, status: r.status || '', note: r.note || '' })));
      toast.success(a.saved);
      setDirty(false);
    } catch (e) {
      const m = String(e?.message || '');
      toast.error(m.includes('wrong_weekday') ? a.errWeekday : m.includes('future_date') ? a.errFuture : m.includes('student_not_in_class') ? a.errStudent : m.includes('forbidden') ? a.errForbidden : t.msg.genericError);
    } finally { setBusy(false); }
  };

  const dateLabel = (d) => new Intl.DateTimeFormat(t.locale, { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(d + 'T12:00:00')) + (recorded[d] ? '  ✓' : '');

  return (
    <>
      <div><h1 className="text-2xl font-semibold tracking-tight">{a.title}</h1><p className="mt-1 max-w-2xl text-sm text-slate-500">{a.sub}</p></div>

      {error && !sessions ? (
        <Card className="p-6"><div className="flex items-center gap-3 text-sm text-slate-600"><AlertTriangle size={18} className="text-amber-600" />{t.msg.genericError}<button onClick={reload} className="ms-auto text-brand">{t.msg.retry}</button></div></Card>
      ) : loading && !sessions ? <Skeleton className="h-40 w-full" /> : !list.length ? (
        <Card className="p-8 text-center text-sm text-slate-500">{a.noClasses}</Card>
      ) : (
        <>
          <Card className="p-4 sm:p-5">
            <div className="grid gap-3 sm:grid-cols-2">
              <Select label={a.class} value={sid} onChange={(v) => { setSid(v); setDate(''); }}>
                {list.map((s) => <option key={s.id} value={s.id}>{s.title} — {dayName(t.locale, s.day, 'short')} {fmtTime(s.start)}</option>)}
              </Select>
              <Select label={a.date} value={date} onChange={setDate}>
                {dates.map((d) => <option key={d} value={d}>{dateLabel(d)}</option>)}
              </Select>
            </div>
            {ses && <p className="mt-3 text-xs text-slate-500">{trackLabel(t, ses.track)}{ses.level ? ' · ' + ses.level : ''} · {ses.teacher}</p>}
          </Card>

          <Card className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
              <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-700">{a.present} {counts.present}</span>
                <span className="rounded-full bg-amber-50 px-2.5 py-1 text-amber-700">{a.late} {counts.late}</span>
                <span className="rounded-full bg-rose-50 px-2.5 py-1 text-rose-700">{a.absent} {counts.absent}</span>
                {counts.none > 0 && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-500">{a.unmarked} {counts.none}</span>}
              </div>
              <button onClick={allPresent} disabled={!rows?.length} className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-white px-3 py-1.5 text-xs font-medium transition-colors hover:bg-slate-50 disabled:opacity-50"><Check size={14} />{a.markAll}</button>
            </div>
            {rows === null ? <div className="space-y-2 p-5"><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" /></div> : !rows.length ? (
              <p className="flex items-center gap-2 px-5 py-8 text-sm text-slate-500"><ClipboardCheck size={18} />{a.noStudents}</p>
            ) : (
              <ul className="divide-y divide-line">
                {rows.map((r) => (
                  <li key={r.student_id} className="px-4 py-3 sm:px-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <a href={'/student/' + r.student_id} onClick={(e) => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); navigate('/student/' + r.student_id); }} className="min-w-0 flex-1 truncate text-sm font-medium hover:text-brand hover:underline">{r.full_name}</a>
                      <div className="flex items-center gap-1.5">
                        {STATES.map(([k, on, hover]) => (
                          <button key={k} onClick={() => mark(r.student_id, k)} aria-pressed={r.status === k} className={'rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ' + (r.status === k ? on : 'border-line bg-white text-slate-600 ' + hover)}>{a[k]}</button>
                        ))}
                        <button onClick={() => setNotes((n) => ({ ...n, [r.student_id]: !n[r.student_id] }))} className={'rounded-lg p-2 transition-colors hover:bg-slate-100 ' + (r.note ? 'text-brand' : 'text-slate-400')} aria-label={a.note} title={a.note}><StickyNote size={15} /></button>
                      </div>
                    </div>
                    {notes[r.student_id] && <input value={r.note || ''} onChange={(e) => note(r.student_id, e.target.value)} maxLength={200} placeholder={a.notePh} className="mt-2 w-full rounded-lg border border-line bg-canvas px-3 py-1.5 text-sm outline-none focus:border-brand focus:bg-white focus:ring-4 focus:ring-brand/10" />}
                  </li>
                ))}
              </ul>
            )}
            <div className="flex items-center justify-between gap-3 border-t border-line bg-canvas px-4 py-3 sm:px-5">
              <span className="text-xs text-slate-500">{dirty ? a.unsaved : recorded[date] ? a.recordedOn : ''}</span>
              <button onClick={save} disabled={busy || !dirty || !rows?.length} className="inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white shadow-sm shadow-brand/30 transition-colors hover:bg-indigo-600 disabled:opacity-50">{busy ? <Loader size={15} className="animate-spin" /> : <Check size={15} />}{a.save}</button>
            </div>
          </Card>
        </>
      )}
    </>
  );
}
