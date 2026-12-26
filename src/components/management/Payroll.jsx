import { useCallback, useState } from 'react';
import { Check, Loader } from 'lucide-react';
import { Card, Skeleton } from '../ui';
import { Empty, LoadError, inputCls, btnGhost, btnPrimary, monthStr, isDenied } from '../formKit';
import { useLive } from '../../lib/useLive';
import { payrollOverview, setTeacherRate, payTeacher } from '../../lib/db';
import { useToast } from '../../lib/toast';
import { useLang } from '../../lib/lang';

const TABLES = ['teachers', 'teacher_rates', 'lesson_logs', 'expenses'];

export default function Payroll() {
  const { t, fmt } = useLang();
  const a = t.mg;
  const toast = useToast();
  const [month, setMonth] = useState(monthStr());
  const [rates, setRates] = useState({});
  const [busy, setBusy] = useState('');
  const [confirm, setConfirm] = useState('');
  const load = useCallback(() => payrollOverview(month + '-01'), [month]);
  const { data, loading, error, reload } = useLive(load, TABLES);
  const num = (v) => Number(v) || 0;

  const saveRate = async (r) => {
    const v = rates[r.teacher_id];
    if (v === undefined || num(v) === num(r.hourly_rate)) return;
    if (num(v) < 0 || num(v) > 5000) return toast.error(a.required);
    try { await setTeacherRate(r.teacher_id, v); toast.success(a.rateSaved); setRates((x) => { const n = { ...x }; delete n[r.teacher_id]; return n; }); reload(); } catch (e) { toast.error(isDenied(e) ? a.adminOnly : t.msg.genericError); }
  };
  const pay = async (r) => {
    if (confirm !== r.teacher_id) return setConfirm(r.teacher_id);
    setBusy(r.teacher_id);
    try { await payTeacher(r.teacher_id, month + '-01'); toast.success(a.paySaved); setConfirm(''); reload(); }
    catch (e) { const m = String(e?.message || ''); toast.error(m.includes('already_paid') ? a.eAlready : m.includes('nothing_to_pay') ? a.eNothing : m.includes('future_month') ? a.eFuture : isDenied(e) ? a.adminOnly : t.msg.genericError); }
    finally { setBusy(''); }
  };

  if (error && !data) return <Card>{isDenied(error) ? <div className="p-8 text-center text-sm text-slate-500">{a.adminOnly}</div> : <LoadError t={t} onRetry={reload} />}</Card>;
  const rows = data || [];
  const totalDue = rows.filter((r) => !r.paid).reduce((s, r) => s + num(r.amount), 0);
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm"><span className="font-medium text-slate-500">{a.month}</span><input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} className={inputCls + ' !w-auto'} /></label>
        <span className="text-xs text-slate-500">{a.pSub}</span>
      </div>
      <Card>
        <div className="flex items-center justify-between border-b border-line p-4"><h2 className="text-base font-semibold">{a.pTitle}</h2><div className="text-sm text-slate-500">{a.totalDue}: <b className="text-ink">{fmt(totalDue)}</b></div></div>
        {loading && !data ? <div className="space-y-3 p-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-12" />)}</div>
          : !rows.length ? <Empty title={a.noTeachers} />
          : (
            <div className="overflow-x-auto"><table className="w-full text-sm">
              <thead className="border-b border-line text-xs text-slate-500"><tr>{[a.teacher, a.rate, a.lessons, a.hours, a.due, a.status].map((h) => <th key={h} className="px-4 py-2.5 text-start font-medium">{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-line">{rows.map((r) => {
                const rate = rates[r.teacher_id] ?? r.hourly_rate;
                return (
                  <tr key={r.teacher_id}>
                    <td className="px-4 py-3 font-medium">{r.full_name}</td>
                    <td className="px-4 py-3"><input type="number" min="0" max="5000" step="5" value={rate} onChange={(e) => setRates((x) => ({ ...x, [r.teacher_id]: e.target.value }))} onBlur={() => saveRate(r)} onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()} aria-label={a.rate} className={inputCls + ' !w-24'} /></td>
                    <td className="px-4 py-3">{r.lessons}</td><td className="px-4 py-3">{num(r.hours)}</td>
                    <td className="px-4 py-3 font-semibold">{fmt(r.paid ? r.paid_amount : r.amount)}</td>
                    <td className="px-4 py-3">
                      {r.paid ? <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-700 ring-1 ring-inset ring-emerald-600/20"><Check size={12} />{a.paid}</span>
                        : num(r.hourly_rate) === 0 && num(r.hours) > 0 ? <span className="text-xs text-amber-700">{a.noRate}</span>
                        : num(r.hours) === 0 ? <span className="text-xs text-slate-400">{a.noHours}</span>
                        : <button onClick={() => pay(r)} disabled={busy === r.teacher_id} className={confirm === r.teacher_id ? btnPrimary : btnGhost}>{busy === r.teacher_id && <Loader size={14} className="animate-spin" />}{confirm === r.teacher_id ? a.confirmPay : a.markPaid}</button>}
                    </td>
                  </tr>
                );
              })}</tbody></table></div>
          )}
        <p className="border-t border-line px-4 py-3 text-xs text-slate-500">{a.rateWarn}</p>
      </Card>
    </>
  );
}
