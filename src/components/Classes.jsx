import { useEffect, useMemo, useState } from 'react';
import { Search, Plus, Pencil, Trash2, Users, X, Loader, AlertTriangle, RefreshCw, CalendarDays, DoorOpen, Video, UserMinus } from 'lucide-react';
import { Card, Skeleton, Select, StatusBadge } from './ui';
import AddSessionModal from './AddSessionModal';
import { useLive } from '../lib/useLive';
import { fetchSessions, insertSession, updateSession, deleteSession, fetchRoster, updateStudent, errKind } from '../lib/db';
import { TRACKS, trackOf, trackLabel, teacherOf, fmtTime, dayName } from '../timetableData';
import { useToast } from '../lib/toast';
import { useLang } from '../lib/lang';

const TABLES = ['timetable_sessions', 'students'];

function Roster({ s, onClose, onChanged }) {
  const { t } = useLang();
  const toast = useToast();
  const [rows, setRows] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const load = () => fetchRoster(s.id).then(setRows).catch(() => setRows([]));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { load(); }, [s.id]);
  const remove = async (st) => {
    setBusyId(st.id);
    try { await updateStudent(st.id, { session_id: null }); toast.success(t.cls.removed); await load(); onChanged(); } catch { toast.error(t.msg.genericError); } finally { setBusyId(null); }
  };
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-0 backdrop-blur-sm sm:items-center sm:p-4" onClick={onClose}>
      <div className="pop flex max-h-[88vh] w-full max-w-lg flex-col rounded-t-2xl border border-line bg-white shadow-2xl sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between border-b border-line px-6 py-4">
          <div><p className="text-xs font-medium text-slate-500">{t.cls.roster}</p><h3 className="text-lg font-semibold">{s.title}</h3><p className="text-sm text-slate-500">{s.enrolled}/{s.cap} {t.tt.seats}</p></div>
          <button onClick={onClose} className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100" aria-label={t.close}><X size={18} /></button>
        </div>
        <div className="overflow-y-auto">
          {rows === null ? <div className="space-y-3 p-6"><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" /></div>
            : rows.length === 0 ? <p className="p-8 text-center text-sm text-slate-500">{t.cls.noRoster}</p>
            : <ul className="divide-y divide-line">{rows.map((st) => (
              <li key={st.id} className="flex items-center justify-between gap-3 px-6 py-3">
                <div className="min-w-0"><div className="truncate text-sm font-medium">{st.full_name}</div><div className="text-xs text-slate-500" dir="ltr">{st.phone}</div></div>
                <div className="flex shrink-0 items-center gap-2">
                  <StatusBadge s={st.payment_status} label={t.status[st.payment_status]} />
                  <button onClick={() => remove(st)} disabled={busyId === st.id} title={t.cls.removeFromClass} aria-label={t.cls.removeFromClass} className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600 disabled:opacity-50">{busyId === st.id ? <Loader size={15} className="animate-spin" /> : <UserMinus size={15} />}</button>
                </div>
              </li>))}</ul>}
        </div>
      </div>
    </div>
  );
}

function Confirm({ s, onCancel, onConfirm, busy }) {
  const { t } = useLang();
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-4 backdrop-blur-sm sm:items-center" onClick={onCancel}>
      <div className="pop w-full max-w-sm rounded-2xl border border-line bg-white p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex h-11 w-11 items-center justify-center rounded-full bg-rose-50 text-rose-600"><Trash2 size={20} /></div>
        <h3 className="mt-4 text-lg font-semibold">{t.cls.deleteTitle}</h3>
        <p className="mt-1 text-sm font-medium">{s.title}</p>
        <p className="mt-2 text-sm text-slate-500">{t.cls.deleteBody}</p>
        <div className="mt-6 flex gap-2">
          <button onClick={onCancel} className="flex-1 rounded-lg border border-line bg-white px-4 py-2 text-sm font-medium transition-colors hover:bg-slate-50">{t.st.cancel}</button>
          <button onClick={onConfirm} disabled={busy} className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-rose-700 disabled:opacity-70">{busy ? <Loader size={15} className="animate-spin" /> : <Trash2 size={15} />}{t.st.remove}</button>
        </div>
      </div>
    </div>
  );
}

export default function Classes() {
  const { t, fmt } = useLang();
  const toast = useToast();
  const c = t.cls;
  const { data, loading, error, reload } = useLive(fetchSessions, TABLES);
  const [q, setQ] = useState('');
  const [track, setTrack] = useState('all');
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(null);
  const [rosterId, setRosterId] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [busy, setBusy] = useState(false);

  const all = data || [];
  const list = useMemo(() => {
    const n = q.trim().toLowerCase();
    return all.filter((s) => (track === 'all' || s.track === track) && (!n || (s.title + ' ' + s.teacher).toLowerCase().includes(n)))
      .sort((a, b) => a.title.localeCompare(b.title) || a.day - b.day || a.start - b.start);
  }, [all, q, track]);

  const fail = (e) => toast.error(errKind(e) === 'conflict' ? t.msg.conflictDb : t.msg.genericError);
  const add = async (row) => { try { await insertSession(row); toast.success(t.msg.sessionAdded); reload(); return true; } catch (e) { fail(e); return false; } };
  const save = async (row) => { try { await updateSession(editing.id, row); toast.success(c.updated); reload(); return true; } catch (e) { fail(e); return false; } };
  const remove = async () => {
    setBusy(true);
    try { await deleteSession(deleting.id); toast.success(c.deleted); setDeleting(null); reload(); } catch (e) { fail(e); } finally { setBusy(false); }
  };
  const roster = all.find((s) => s.id === rosterId) || null;

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-2xl font-semibold tracking-tight">{c.title}</h1><p className="mt-1 text-sm text-slate-500">{c.sub}</p></div>
        <button onClick={() => setAdding(true)} disabled={!data} className="inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white shadow-sm shadow-brand/30 transition-all hover:-translate-y-px hover:bg-indigo-600 hover:shadow-md disabled:opacity-60"><Plus size={16} />{c.add}</button>
      </div>

      <Card className="p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="relative min-w-[14rem] flex-[2]">
            <Search size={15} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={c.searchPh} className="w-full rounded-lg border border-line bg-canvas py-2 ps-9 pe-3 text-sm outline-none transition-all placeholder:text-slate-400 focus:border-brand focus:bg-white focus:ring-4 focus:ring-brand/10" />
          </div>
          <Select className="min-w-[10rem] flex-1" label={t.tt.fTrack} value={track} onChange={setTrack}>
            <option value="all">{t.tt.allTracks}</option>{TRACKS.map((x) => <option key={x.key} value={x.key}>{trackLabel(t, x.key)}</option>)}
          </Select>
        </div>
      </Card>

      {loading && !data ? <Card className="space-y-3 p-6">{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-12 w-full" />)}</Card>
        : error && !data ? (
          <Card className="mx-auto max-w-md p-8 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-rose-50 text-rose-600"><AlertTriangle size={22} /></div>
            <p className="mt-4 font-medium">{t.msg.loadError}</p>
            <button onClick={reload} className="mt-4 inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-indigo-600"><RefreshCw size={15} />{t.msg.retry}</button>
          </Card>
        ) : (
          <Card>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[860px] text-sm">
                <thead><tr className="bg-canvas text-xs font-medium uppercase tracking-wide text-slate-500">
                  {[c.colClass, c.colSchedule, c.colTeacher, c.colSeats, c.colPrice, ''].map((h, i) => <th key={i} className="px-5 py-3 text-start font-medium sm:px-6">{h}</th>)}
                </tr></thead>
                <tbody className="divide-y divide-line">
                  {list.map((s) => {
                    const tr = trackOf(s.track);
                    const pct = Math.round((s.enrolled / s.cap) * 100);
                    return (
                      <tr key={s.id} className="transition-colors hover:bg-slate-50/70">
                        <td className="px-5 py-3 sm:px-6"><div className="flex items-center gap-3"><span className={'h-9 w-1.5 rounded-full ' + tr.bar}></span><div><div className="font-medium">{s.title}</div><div className="text-xs text-slate-500">{trackLabel(t, s.track)}{s.level ? ' · ' + s.level : ''}</div></div></div></td>
                        <td className="px-5 py-3 text-slate-600 sm:px-6"><div className="flex items-center gap-1.5"><CalendarDays size={14} className="text-slate-400" />{dayName(t.locale, s.day)} <span dir="ltr">{fmtTime(s.start)}–{fmtTime(s.start + s.dur)}</span></div><div className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500">{s.mode === 'online' ? <Video size={13} className="text-indigo-500" /> : <DoorOpen size={13} className="text-slate-400" />}{s.mode === 'online' ? t.onl.online : t.tt.room + ' ' + s.room}</div></td>
                        <td className="px-5 py-3 text-slate-600 sm:px-6">{teacherOf(s.teacher).name}</td>
                        <td className="px-5 py-3 sm:px-6"><div className="w-32"><div className="mb-1 flex justify-between text-xs"><span className={pct >= 100 ? 'font-semibold text-rose-600' : 'text-slate-600'}>{s.enrolled}/{s.cap}</span><span className="text-slate-400">{pct}%</span></div><div className="h-1.5 overflow-hidden rounded-full bg-slate-100"><div className={'h-full rounded-full ' + (pct >= 100 ? 'bg-rose-500' : tr.bar)} style={{ width: Math.min(100, pct) + '%' }}></div></div></div></td>
                        <td className="whitespace-nowrap px-5 py-3 font-medium sm:px-6">{fmt(s.price)}<span className="text-xs font-normal text-slate-400"> / {t.pt.month.split('/')[1]?.trim() || ''}</span></td>
                        <td className="px-5 py-3 sm:px-6"><div className="flex items-center justify-end gap-1">
                          <button onClick={() => setRosterId(s.id)} className="inline-flex items-center gap-1 rounded-lg border border-line bg-white px-2.5 py-1.5 text-xs font-medium transition-all hover:border-brand hover:text-brand"><Users size={13} />{s.enrolled}</button>
                          <button onClick={() => setEditing(s)} title={c.edit} aria-label={c.edit} className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-slate-100 hover:text-ink"><Pencil size={15} /></button>
                          <button onClick={() => setDeleting(s)} title={t.st.remove} aria-label={t.st.remove} className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600"><Trash2 size={15} /></button>
                        </div></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {list.length === 0 && <div className="p-10 text-center text-sm text-slate-500">{all.length === 0 ? c.empty : t.noRes}</div>}
            </div>
          </Card>
        )}

      {adding && <AddSessionModal sessions={all} onAdd={add} onClose={() => setAdding(false)} />}
      {editing && <AddSessionModal sessions={all} session={editing} onAdd={save} onClose={() => setEditing(null)} />}
      {roster && <Roster s={roster} onClose={() => setRosterId(null)} onChanged={reload} />}
      {deleting && <Confirm s={deleting} busy={busy} onCancel={() => setDeleting(null)} onConfirm={remove} />}
    </>
  );
}
