import { navigate } from '../lib/router';
import { useMemo, useState } from 'react';
import { KeyRound, Search, UserPlus, Pencil, Trash2, ArrowUpRight, AlertTriangle, RefreshCw, X, Loader } from 'lucide-react';
import { Card, StatusBadge, Skeleton, Select } from './ui';
import StudentModal from './StudentModal';
import AddStudentModal from './AddStudentModal';
import BulkPasswords from './BulkPasswords';
import { useLive } from '../lib/useLive';
import { fetchStudents, deleteStudent } from '../lib/db';
import { TRACKS, trackLabel } from '../timetableData';
import { useToast } from '../lib/toast';
import { useLang } from '../lib/lang';
import { useAuth } from '../lib/auth';

const TABLES = ['students', 'payments'];
const PAY = ['Paid', 'Partial', 'Pending', 'Overdue'];
const ENROLL_STYLE = { pending: 'bg-slate-100 text-slate-700', active: 'bg-indigo-50 text-brand', inactive: 'bg-rose-50 text-rose-700' };
const PAGE = 25;

function ConfirmDelete({ s, onCancel, onConfirm, busy }) {
  const { t } = useLang();
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-4 backdrop-blur-sm sm:items-center" onClick={onCancel}>
      <div className="pop w-full max-w-sm rounded-2xl border border-line bg-white p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex h-11 w-11 items-center justify-center rounded-full bg-rose-50 text-rose-600"><Trash2 size={20} /></div>
        <h3 className="mt-4 text-lg font-semibold">{t.st.deleteTitle}</h3>
        <p className="mt-1 text-sm font-medium">{s.full_name}</p>
        <p className="mt-2 text-sm text-slate-500">{t.st.deleteBody}</p>
        <div className="mt-6 flex gap-2">
          <button onClick={onCancel} className="flex-1 rounded-lg border border-line bg-white px-4 py-2 text-sm font-medium transition-colors hover:bg-slate-50">{t.st.cancel}</button>
          <button onClick={onConfirm} disabled={busy} className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-rose-700 disabled:opacity-70">
            {busy ? <Loader size={15} className="animate-spin" /> : <Trash2 size={15} />}{t.st.remove}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function Students() {
  const { t, fmt } = useLang();
  const toast = useToast();
  const st = t.st;
  const { data, loading, error, reload } = useLive(fetchStudents, TABLES);
  const [q, setQ] = useState('');
  const [pay, setPay] = useState('all');
  const [enroll, setEnroll] = useState('all');
  const [track, setTrack] = useState('all');
  const [limit, setLimit] = useState(PAGE);
  const [viewId, setViewId] = useState(null);
  const [editing, setEditing] = useState(null);
  const [adding, setAdding] = useState(false);
  const [bulk, setBulk] = useState(false);
  const { isTeacher } = useAuth();
  const [deleting, setDeleting] = useState(null);
  const [busy, setBusy] = useState(false);

  const all = data || [];
  const counts = useMemo(() => { const c = { all: all.length }; PAY.forEach((k) => { c[k] = all.filter((s) => s.payment_status === k).length; }); return c; }, [all]);
  const list = useMemo(() => {
    const n = q.trim().toLowerCase();
    return all.filter((s) =>
      (!n || (s.full_name + ' ' + s.phone + ' ' + s.track).toLowerCase().includes(n)) &&
      (pay === 'all' || s.payment_status === pay) && (enroll === 'all' || s.status === enroll) && (track === 'all' || s.language === track));
  }, [all, q, pay, enroll, track]);
  const filtered = q || pay !== 'all' || enroll !== 'all' || track !== 'all';
  const clear = () => { setQ(''); setPay('all'); setEnroll('all'); setTrack('all'); };
  const dfmt = new Intl.DateTimeFormat(t.locale, { day: 'numeric', month: 'short', year: 'numeric' });
  const viewing = all.find((s) => s.id === viewId) || null;

  const confirmDelete = async () => {
    setBusy(true);
    try { await deleteStudent(deleting.id); toast.success(st.deleted); setDeleting(null); reload(); } catch { toast.error(t.msg.genericError); } finally { setBusy(false); }
  };

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{st.pageTitle}</h1>
          <p className="mt-1 text-sm text-slate-500">{st.pageSub}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {!isTeacher && <button onClick={() => setBulk(true)} className="inline-flex items-center gap-2 rounded-lg border border-line bg-white px-4 py-2 text-sm font-medium transition-colors hover:bg-slate-50"><KeyRound size={16} />{t.bp.open}</button>}
        <button onClick={() => setAdding(true)} className="inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white shadow-sm shadow-brand/30 transition-all hover:-translate-y-px hover:bg-indigo-600 hover:shadow-md"><UserPlus size={16} />{st.addStudent}</button>
        </div>
      </div>

      <Card className="p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="relative min-w-[14rem] flex-[2]">
            <Search size={15} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={q} onChange={(e) => { setQ(e.target.value); setLimit(PAGE); }} placeholder={st.searchPh} className="w-full rounded-lg border border-line bg-canvas py-2 ps-9 pe-3 text-sm outline-none transition-all placeholder:text-slate-400 focus:border-brand focus:bg-white focus:ring-4 focus:ring-brand/10" />
          </div>
          <Select className="min-w-[9rem] flex-1" label={st.statusL} value={enroll} onChange={setEnroll}>
            <option value="all">{st.allEnrollment}</option>
            {['pending', 'active', 'inactive'].map((k) => <option key={k} value={k}>{st.statusMap[k]}</option>)}
          </Select>
          <Select className="min-w-[9rem] flex-1" label={t.tt.fTrack} value={track} onChange={setTrack}>
            <option value="all">{t.tt.allTracks}</option>
            {TRACKS.map((x) => <option key={x.key} value={x.key}>{trackLabel(t, x.key)}</option>)}
          </Select>
          {filtered && <button onClick={clear} className="mb-1.5 inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-brand transition-colors hover:bg-indigo-50"><X size={13} />{t.tt.clear}</button>}
        </div>
        <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-3">
          {['all', ...PAY].map((k) => (
            <button key={k} onClick={() => { setPay(k); setLimit(PAGE); }} className={'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-all ' + (pay === k ? 'border-brand bg-indigo-50 text-brand' : 'border-line bg-white text-slate-600 hover:border-slate-300')}>
              {k === 'all' ? st.allPayments : t.status[k]}<span className="rounded-full bg-white/80 px-1.5 text-[11px] font-semibold text-slate-500">{counts[k]}</span>
            </button>
          ))}
        </div>
      </Card>

      {loading && !data ? (
        <Card className="space-y-3 p-6">{[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-11 w-full" />)}</Card>
      ) : error && !data ? (
        <Card className="mx-auto max-w-md p-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-rose-50 text-rose-600"><AlertTriangle size={22} /></div>
          <p className="mt-4 font-medium">{t.msg.loadError}</p>
          <button onClick={reload} className="mt-4 inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-indigo-600"><RefreshCw size={15} />{t.msg.retry}</button>
        </Card>
      ) : (
        <Card>
          <div className="flex items-center justify-between border-b border-line px-5 py-3 sm:px-6"><span className="text-sm text-slate-500"><b className="text-ink">{list.length}</b> {st.count}</span></div>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-sm">
              <thead>
                <tr className="bg-canvas text-xs font-medium uppercase tracking-wide text-slate-500">
                  {[t.cols[0], t.cols[1], st.statusL, t.cols[2], t.balance, st.regCol, ''].map((c, i) => <th key={i} className="px-5 py-3 text-start font-medium sm:px-6">{c}</th>)}
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {list.slice(0, limit).map((s) => {
                  const bal = Math.max(0, Number(s.tuition_fee) - Number(s.paid));
                  return (
                    <tr key={s.id} className="transition-colors hover:bg-slate-50/70">
                      <td className="px-5 py-3 sm:px-6">
                        <div className="flex items-center gap-3">
                          <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-xs font-semibold text-brand">{s.full_name.split(' ').map((p) => p[0]).slice(0, 2).join('')}</div>
                          <div><a href={'/student/' + s.id} onClick={(e) => { if (e.metaKey || e.ctrlKey) return; e.preventDefault(); navigate('/student/' + s.id); }} className="font-medium hover:text-brand hover:underline">{s.full_name}</a><div className="text-xs text-slate-500" dir="ltr">{s.phone}</div></div>
                        </div>
                      </td>
                      <td className="px-5 py-3 sm:px-6"><span className="rounded-md border border-line bg-white px-2 py-1 text-xs font-medium">{s.track}</span></td>
                      <td className="px-5 py-3 sm:px-6"><span className={'rounded-full px-2.5 py-1 text-xs font-medium ' + ENROLL_STYLE[s.status]}>{st.statusMap[s.status]}</span></td>
                      <td className="px-5 py-3 sm:px-6"><StatusBadge s={s.payment_status} label={t.status[s.payment_status]} /></td>
                      <td className={'px-5 py-3 font-medium sm:px-6 ' + (bal > 0 ? 'text-rose-600' : 'text-slate-400')}>{fmt(bal)}</td>
                      <td className="px-5 py-3 text-slate-500 sm:px-6">{dfmt.format(new Date(s.registered_at))}</td>
                      <td className="px-5 py-3 sm:px-6">
                        <div className="flex items-center justify-end gap-1">
                          <button onClick={() => setViewId(s.id)} className="inline-flex items-center gap-1 rounded-lg border border-line bg-white px-2.5 py-1.5 text-xs font-medium transition-all hover:border-brand hover:text-brand">{t.view}<ArrowUpRight size={13} className="rtl:-scale-x-100" /></button>
                          <button onClick={() => setEditing(s)} title={st.edit} aria-label={st.edit} className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-slate-100 hover:text-ink"><Pencil size={15} /></button>
                          <button onClick={() => setDeleting(s)} title={st.remove} aria-label={st.remove} className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600"><Trash2 size={15} /></button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {list.length === 0 && <div className="p-10 text-center text-sm text-slate-500">{all.length === 0 ? st.noStudents : t.noRes}</div>}
          </div>
          {list.length > limit && <div className="border-t border-line p-3 text-center"><button onClick={() => setLimit((l) => l + PAGE)} className="rounded-lg px-4 py-2 text-sm font-medium text-brand transition-colors hover:bg-indigo-50">{st.more} ({list.length - limit})</button></div>}
        </Card>
      )}

      {viewing && <StudentModal student={viewing} onClose={() => setViewId(null)} onChanged={reload} />}
      {bulk && <BulkPasswords onClose={() => setBulk(false)} />}
      {adding && <AddStudentModal onClose={() => setAdding(false)} onSaved={reload} />}
      {editing && <AddStudentModal student={editing} onClose={() => setEditing(null)} onSaved={reload} />}
      {deleting && <ConfirmDelete s={deleting} busy={busy} onCancel={() => setDeleting(null)} onConfirm={confirmDelete} />}
    </>
  );
}
