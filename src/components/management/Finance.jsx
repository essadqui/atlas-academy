import { useCallback, useMemo, useState } from 'react';
import { Plus, Trash2, Wallet } from 'lucide-react';
import { Card, Skeleton } from '../ui';
import { Field, Modal, Empty, LoadError, inputCls, btnPrimary, btnGhost, todayStr, monthStr, lastDay, isDenied } from '../formKit';
import { useLive } from '../../lib/useLive';
import { financeMonthly, financeBreakdown, listExpenses, saveExpense, deleteExpense, listCampaigns } from '../../lib/db';
import { useToast } from '../../lib/toast';
import { useLang } from '../../lib/lang';

const CATS = ['rent', 'salaries', 'utilities', 'marketing', 'supplies', 'maintenance', 'equipment', 'taxes', 'other'];
const TABLES = ['payments', 'expenses'];

export default function Finance() {
  const { t, fmt } = useLang();
  const a = t.mg;
  const toast = useToast();
  const [month, setMonth] = useState(monthStr());
  const [adding, setAdding] = useState(false);
  const [confirmDel, setConfirmDel] = useState(null);
  const load = useCallback(async () => {
    const [hist, br, ex] = await Promise.all([financeMonthly(12), financeBreakdown(month + '-01', lastDay(month)), listExpenses(month + '-01', lastDay(month))]);
    return { hist, br, ex };
  }, [month]);
  const { data, loading, error, reload } = useLive(load, TABLES);
  const camps = useLive(useCallback(() => listCampaigns().catch(() => []), []), ['campaigns']).data || [];

  const cur = useMemo(() => data?.hist.find((r) => r.month.slice(0, 7) === month), [data, month]);
  const monthName = (ym) => new Intl.DateTimeFormat(t.locale, { month: 'short' }).format(new Date(ym.slice(0, 7) + '-15T12:00:00'));
  const peak = Math.max(1, ...(data?.hist || []).flatMap((r) => [Number(r.income), Number(r.expenses)]));
  const fmtDate = (d) => new Intl.DateTimeFormat(t.locale, { day: 'numeric', month: 'short' }).format(new Date(d + 'T12:00:00'));
  const remove = async (e) => {
    if (confirmDel !== e.id) return setConfirmDel(e.id);
    try { await deleteExpense(e.id); toast.success(a.expDeleted); setConfirmDel(null); reload(); } catch { toast.error(t.msg.genericError); }
  };

  if (error && !data) return <Card>{isDenied(error) ? <div className="p-8 text-center text-sm text-slate-500">{a.adminOnly}</div> : <LoadError t={t} onRetry={reload} />}</Card>;
  const profit = cur ? Number(cur.profit) : 0;
  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <label className="flex items-center gap-2 text-sm"><span className="font-medium text-slate-500">{a.month}</span><input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} className={inputCls + ' !w-auto'} /></label>
        <span className="text-xs text-slate-500">{a.fNote}</span>
      </div>
      <div className="grid gap-3 sm:grid-cols-3">
        {loading && !data ? [0, 1, 2].map((i) => <Skeleton key={i} className="h-20" />) : (
          <>
            <Card className="p-4"><div className="text-xs font-medium text-slate-500">{a.income}</div><div className="text-2xl font-semibold text-emerald-700">{fmt(cur?.income || 0)}</div></Card>
            <Card className="p-4"><div className="text-xs font-medium text-slate-500">{a.expenses}</div><div className="text-2xl font-semibold text-rose-700">{fmt(cur?.expenses || 0)}</div></Card>
            <Card className="p-4"><div className="text-xs font-medium text-slate-500">{profit < 0 ? a.loss : a.profit}</div><div className={'text-2xl font-semibold ' + (profit < 0 ? 'text-rose-700' : 'text-ink')}>{fmt(profit)}</div></Card>
          </>
        )}
      </div>
      {data && (
        <Card className="p-5">
          <div className="flex items-center justify-between"><h2 className="text-base font-semibold">{a.history}</h2>
            <div className="flex gap-3 text-xs font-medium text-slate-600"><span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-emerald-500" />{a.income}</span><span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-rose-400" />{a.expenses}</span></div></div>
          <div className="mt-4 flex h-44 items-end gap-2" dir="ltr">
            {data.hist.map((r) => (
              <button key={r.month} onClick={() => setMonth(r.month.slice(0, 7))} title={`${r.month.slice(0, 7)} · ${a.income} ${fmt(r.income)} · ${a.expenses} ${fmt(r.expenses)}`}
                className={'flex h-full flex-1 flex-col justify-end rounded-md px-0.5 pb-0 transition-colors ' + (r.month.slice(0, 7) === month ? 'bg-indigo-50' : 'hover:bg-slate-50')}>
                <div className="flex flex-1 items-end justify-center gap-0.5">
                  <div className="w-2/5 rounded-t bg-emerald-500" style={{ height: (Number(r.income) / peak) * 100 + '%' }} />
                  <div className="w-2/5 rounded-t bg-rose-400" style={{ height: (Number(r.expenses) / peak) * 100 + '%' }} />
                </div>
                <div className="mt-1 text-center text-[11px] text-slate-500">{monthName(r.month)}</div>
              </button>
            ))}
          </div>
        </Card>
      )}
      <div className="grid gap-5 lg:grid-cols-[18rem_1fr]">
        <Card className="p-5">
          <h2 className="text-base font-semibold">{a.byCat}</h2>
          {!data?.br.length ? <p className="mt-3 text-sm text-slate-500">{a.noExpenses}</p> : (
            <ul className="mt-3 space-y-3">{data.br.map((c) => (
              <li key={c.category}><div className="mb-1 flex justify-between text-sm"><span>{a.cats[c.category]}</span><b>{fmt(c.total)}</b></div>
                <div className="h-1.5 rounded-full bg-slate-100"><div className="h-full rounded-full bg-rose-400" style={{ width: (Number(c.total) / Number(data.br[0].total)) * 100 + '%' }} /></div></li>
            ))}</ul>
          )}
        </Card>
        <Card>
          <div className="flex items-center justify-between gap-3 border-b border-line p-4"><p className="text-xs text-slate-500">{a.salaryAuto}</p><button onClick={() => setAdding(true)} className={btnPrimary + ' shrink-0'}><Plus size={16} />{a.addExpense}</button></div>
          {!data?.ex.length ? <Empty icon={Wallet} title={a.noExpenses} action={<button onClick={() => setAdding(true)} className={btnPrimary}><Plus size={16} />{a.addExpense}</button>} /> : (
            <div className="overflow-x-auto"><table className="w-full text-sm">
              <thead className="border-b border-line text-xs text-slate-500"><tr>{[a.colDate, a.colCat, a.colDesc, a.colAmount, ''].map((h, i) => <th key={i} className="px-4 py-2.5 text-start font-medium">{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-line">{data.ex.map((e) => (
                <tr key={e.id}><td className="whitespace-nowrap px-4 py-3 text-slate-600">{fmtDate(e.spent_on)}</td><td className="px-4 py-3">{a.cats[e.category]}</td><td className="px-4 py-3 text-slate-600">{e.description || '—'}</td>
                  <td className="whitespace-nowrap px-4 py-3 font-semibold">{fmt(e.amount)}</td>
                  <td className="px-4 py-3 text-end"><button onClick={() => remove(e)} className="rounded-md p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600" aria-label={a.delete}>{confirmDel === e.id ? <span className="px-1 text-xs font-medium text-rose-600">{a.confirmDelete}</span> : <Trash2 size={15} />}</button></td></tr>
              ))}</tbody></table></div>
          )}
        </Card>
      </div>
      {adding && <ExpenseModal camps={camps} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); reload(); }} />}
    </>
  );
}

function ExpenseModal({ camps, onClose, onSaved }) {
  const { t } = useLang();
  const a = t.mg;
  const toast = useToast();
  const [f, setF] = useState({ spent_on: todayStr(), category: 'rent', amount: '', description: '', campaign_id: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const save = async () => {
    if (!(Number(f.amount) > 0)) return setErr(a.amountBad);
    if (!f.spent_on) return setErr(a.required);
    setBusy(true); setErr('');
    try { await saveExpense(f); toast.success(a.expSaved); onSaved(); } catch (e) { setErr(isDenied(e) ? a.adminOnly : t.msg.genericError); } finally { setBusy(false); }
  };
  return (
    <Modal title={a.addExpense} onClose={onClose} onSubmit={save} busy={busy} saveLabel={a.save} cancelLabel={a.cancel} closeLabel={a.cancel}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={a.date}><input type="date" value={f.spent_on} onChange={set('spent_on')} className={inputCls} /></Field>
        <Field label={a.category}><select value={f.category} onChange={set('category')} className={inputCls}>{CATS.map((c) => <option key={c} value={c}>{a.cats[c]}</option>)}</select></Field>
        <Field label={a.amount}><input type="number" min="0" step="10" value={f.amount} onChange={set('amount')} className={inputCls} /></Field>
        <Field label={a.campaign}><select value={f.campaign_id} onChange={set('campaign_id')} className={inputCls}><option value="">{a.noCampaign}</option>{camps.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
      </div>
      <Field label={a.description}><input value={f.description} onChange={set('description')} placeholder={a.descPh} maxLength={200} className={inputCls} /></Field>
      {err && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-800">{err}</div>}
    </Modal>
  );
}
