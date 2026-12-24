import { useMemo, useState } from 'react';
import { Search, Plus, Pencil, Trash2, X, Loader, AlertTriangle, RefreshCw, Phone, Mail, Check } from 'lucide-react';
import { Card, Skeleton, Select } from './ui';
import { useLive } from '../lib/useLive';
import { teachersPageData, insertTeacher, updateTeacher, deleteTeacher, errKind } from '../lib/db';
import { TRACKS, trackOf, trackLabel } from '../timetableData';
import { useToast } from '../lib/toast';
import { useLang } from '../lib/lang';

const TABLES = ['teachers', 'timetable_sessions'];
const PHONE = /^\+?[0-9 ()-]{8,20}$/;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const inputCls = 'w-full rounded-lg border border-line bg-white px-3 py-2 text-sm outline-none transition-all placeholder:text-slate-400 hover:border-slate-300 focus:border-brand focus:ring-4 focus:ring-brand/10';

function TeacherModal({ teacher, onClose, onSaved }) {
  const { t } = useLang();
  const toast = useToast();
  const c = t.tch;
  const [f, setF] = useState({ name: teacher?.full_name || '', track: teacher?.track || 'German', phone: teacher?.phone || '', email: teacher?.email || '', active: teacher ? teacher.active : true });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));

  const save = async (e) => {
    e.preventDefault();
    if (f.name.trim().length < 2) return setErr(c.invalid);
    if ((f.phone.trim() && !PHONE.test(f.phone.trim())) || (f.email.trim() && !EMAIL.test(f.email.trim()))) return setErr(c.invalidContact);
    setBusy(true);
    setErr('');
    const row = { full_name: f.name.trim(), track: f.track, phone: f.phone.trim() || null, email: f.email.trim() || null, active: f.active };
    try {
      if (teacher) await updateTeacher(teacher.id, row); else await insertTeacher(row);
      toast.success(teacher ? c.saved : c.added);
      onSaved();
      onClose();
    } catch (er) {
      setErr(errKind(er) === 'duplicate' ? c.duplicate : t.msg.genericError);
    } finally { setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-0 backdrop-blur-sm sm:items-center sm:p-4" onClick={onClose}>
      <form onSubmit={save} noValidate className="pop flex max-h-[92vh] w-full max-w-md flex-col rounded-t-2xl border border-line bg-white shadow-2xl sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <h3 className="text-lg font-semibold">{teacher ? c.editTitle : c.newTitle}</h3>
          <button type="button" onClick={onClose} className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100" aria-label={t.close}><X size={18} /></button>
        </div>
        <div className="space-y-4 overflow-y-auto px-6 py-5">
          <label className="block"><span className="mb-1 block text-xs font-medium text-slate-500">{c.fullName}</span><input value={f.name} onChange={(e) => set('name', e.target.value)} className={inputCls} /></label>
          <Select label={c.track} value={f.track} onChange={(v) => set('track', v)}>{TRACKS.map((x) => <option key={x.key} value={x.key}>{trackLabel(t, x.key)}</option>)}</Select>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block"><span className="mb-1 block text-xs font-medium text-slate-500">{c.phone}</span><input type="tel" dir="ltr" value={f.phone} onChange={(e) => set('phone', e.target.value)} className={inputCls + ' text-start'} /></label>
            <label className="block"><span className="mb-1 block text-xs font-medium text-slate-500">{c.email}</span><input type="email" dir="ltr" value={f.email} onChange={(e) => set('email', e.target.value)} className={inputCls + ' text-start'} /></label>
          </div>
          <label className="flex cursor-pointer items-center gap-3 rounded-lg border border-line px-3 py-2.5 text-sm font-medium">
            <input type="checkbox" checked={f.active} onChange={(e) => set('active', e.target.checked)} className="h-4 w-4 rounded border-line accent-brand" />{c.activeL}
          </label>
          {err && <div role="alert" className="pop rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-800">{err}</div>}
        </div>
        <div className="flex gap-2 border-t border-line px-6 py-4">
          <button type="button" onClick={onClose} className="flex-1 rounded-lg border border-line bg-white px-4 py-2.5 text-sm font-medium transition-colors hover:bg-slate-50 sm:flex-none">{t.st.cancel}</button>
          <button type="submit" disabled={busy} className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-brand px-4 py-2.5 text-sm font-semibold text-white shadow-sm shadow-brand/30 transition-all hover:bg-indigo-600 disabled:opacity-70">{busy ? <Loader size={16} className="animate-spin" /> : <Check size={16} />}{c.save}</button>
        </div>
      </form>
    </div>
  );
}

export default function Teachers() {
  const { t } = useLang();
  const toast = useToast();
  const c = t.tch;
  const { data, loading, error, reload } = useLive(teachersPageData, TABLES);
  const [q, setQ] = useState('');
  const [track, setTrack] = useState('all');
  const [modal, setModal] = useState(null);       // null | 'new' | teacher row
  const [deleting, setDeleting] = useState(null);
  const [busy, setBusy] = useState(false);

  const rows = useMemo(() => {
    if (!data) return [];
    const n = q.trim().toLowerCase();
    return data.teachers
      .filter((x) => (track === 'all' || x.track === track) && (!n || x.full_name.toLowerCase().includes(n)))
      .map((x) => {
        const mine = data.sessions.filter((s) => s.teacher === x.full_name);
        return { ...x, classes: mine.length, hours: mine.reduce((a, s) => a + s.dur_min, 0) / 60, students: mine.reduce((a, s) => a + s.enrolled, 0) };
      });
  }, [data, q, track]);

  const confirmDelete = async () => {
    setBusy(true);
    try { await deleteTeacher(deleting.id); toast.success(c.deleted); setDeleting(null); reload(); }
    catch (e) { toast.error(errKind(e) === 'teacherBusy' ? c.hasClasses : t.msg.genericError); setDeleting(null); }
    finally { setBusy(false); }
  };

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-2xl font-semibold tracking-tight">{c.title}</h1><p className="mt-1 text-sm text-slate-500">{c.sub}</p></div>
        <button onClick={() => setModal('new')} disabled={!data} className="inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white shadow-sm shadow-brand/30 transition-all hover:-translate-y-px hover:bg-indigo-600 hover:shadow-md disabled:opacity-60"><Plus size={16} />{c.add}</button>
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

      {loading && !data ? <Card className="space-y-3 p-6">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-14 w-full" />)}</Card>
        : error && !data ? (
          <Card className="mx-auto max-w-md p-8 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-rose-50 text-rose-600"><AlertTriangle size={22} /></div>
            <p className="mt-4 font-medium">{t.msg.loadError}</p>
            <p className="mt-1 text-sm text-slate-500">{c.setup}</p>
            <button onClick={reload} className="mt-4 inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-indigo-600"><RefreshCw size={15} />{t.msg.retry}</button>
          </Card>
        ) : (
          <Card>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[780px] text-sm">
                <thead><tr className="bg-canvas text-xs font-medium uppercase tracking-wide text-slate-500">
                  {[c.colName, c.colTrack, c.colContact, c.colLoad, ''].map((h, i) => <th key={i} className="px-5 py-3 text-start font-medium sm:px-6">{h}</th>)}
                </tr></thead>
                <tbody className="divide-y divide-line">
                  {rows.map((x) => (
                    <tr key={x.id} className="transition-colors hover:bg-slate-50/70">
                      <td className="px-5 py-3 sm:px-6"><div className="flex items-center gap-3">
                        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-xs font-semibold text-brand">{x.full_name.split(' ').map((p) => p[0]).slice(0, 2).join('')}</div>
                        <div><div className="font-medium">{x.full_name}</div><span className={'mt-0.5 inline-block rounded-full px-2 py-0.5 text-[11px] font-medium ' + (x.active ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500')}>{x.active ? c.active : c.inactive}</span></div>
                      </div></td>
                      <td className="px-5 py-3 sm:px-6">{x.track ? <span className="inline-flex items-center gap-1.5 text-slate-700"><span className={'h-2 w-2 rounded-full ' + trackOf(x.track).bar}></span>{trackLabel(t, x.track)}</span> : '—'}</td>
                      <td className="px-5 py-3 text-xs text-slate-500 sm:px-6"><div className="space-y-0.5" dir="ltr">
                        {x.phone && <div className="flex items-center gap-1.5"><Phone size={12} />{x.phone}</div>}
                        {x.email && <div className="flex items-center gap-1.5"><Mail size={12} />{x.email}</div>}
                        {!x.phone && !x.email && '—'}
                      </div></td>
                      <td className="px-5 py-3 text-slate-600 sm:px-6"><div className="font-medium text-ink">{x.classes} {c.classes} · {x.hours % 1 ? x.hours.toFixed(1) : x.hours} {c.hours}</div><div className="text-xs text-slate-500">{x.students} {c.studentsTaught}</div></td>
                      <td className="px-5 py-3 sm:px-6"><div className="flex items-center justify-end gap-1">
                        <button onClick={() => setModal(x)} title={t.cls.edit} aria-label={t.cls.edit} className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-slate-100 hover:text-ink"><Pencil size={15} /></button>
                        <button onClick={() => setDeleting(x)} title={t.st.remove} aria-label={t.st.remove} className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600"><Trash2 size={15} /></button>
                      </div></td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {rows.length === 0 && <div className="p-10 text-center text-sm text-slate-500">{data && data.teachers.length === 0 ? c.empty : t.noRes}</div>}
            </div>
          </Card>
        )}

      {modal && <TeacherModal teacher={modal === 'new' ? null : modal} onClose={() => setModal(null)} onSaved={reload} />}
      {deleting && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-4 backdrop-blur-sm sm:items-center" onClick={() => setDeleting(null)}>
          <div className="pop w-full max-w-sm rounded-2xl border border-line bg-white p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-rose-50 text-rose-600"><Trash2 size={20} /></div>
            <h3 className="mt-4 text-lg font-semibold">{c.deleteTitle}</h3>
            <p className="mt-1 text-sm font-medium">{deleting.full_name}</p>
            <p className="mt-2 text-sm text-slate-500">{c.deleteBody}</p>
            <div className="mt-6 flex gap-2">
              <button onClick={() => setDeleting(null)} className="flex-1 rounded-lg border border-line bg-white px-4 py-2 text-sm font-medium transition-colors hover:bg-slate-50">{t.st.cancel}</button>
              <button onClick={confirmDelete} disabled={busy} className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-rose-700 disabled:opacity-70">{busy ? <Loader size={15} className="animate-spin" /> : <Trash2 size={15} />}{t.st.remove}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
