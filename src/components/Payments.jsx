import { useMemo, useState } from 'react';
import { Plus, Download, Search, Trash2, X, Loader, AlertTriangle, RefreshCw, Wallet, Receipt, TrendingUp, Clock, Check } from 'lucide-react';
import { Card, Skeleton, Select } from './ui';
import { useLive } from '../lib/useLive';
import { paymentsPageData, insertPayment, deletePayment } from '../lib/db';
import { useToast } from '../lib/toast';
import { useLang } from '../lib/lang';

const TABLES = ['payments', 'students'];
const METHODS = ['cash', 'card', 'transfer'];
const METHOD_STYLE = { cash: 'bg-emerald-50 text-emerald-700', card: 'bg-indigo-50 text-brand', transfer: 'bg-sky-50 text-sky-700' };
const PAGE = 25;
const inputCls = 'w-full rounded-lg border border-line bg-white px-3 py-2 text-sm outline-none transition-all placeholder:text-slate-400 hover:border-slate-300 focus:border-brand focus:ring-4 focus:ring-brand/10';

function since(range) {
  const n = new Date();
  if (range === 0) return new Date(n.getFullYear(), n.getMonth(), 1);
  if (range === 1) return new Date(Date.now() - 30 * 864e5);
  if (range === 2) return new Date(n.getFullYear(), 0, 1);
  return new Date(0);
}

function RecordModal({ students, onClose, onSaved }) {
  const { t, fmt } = useLang();
  const toast = useToast();
  const p = t.pay;
  const [q, setQ] = useState('');
  const [sel, setSel] = useState(null);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('cash');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const bal = (s) => Math.max(0, Number(s.tuition_fee) - Number(s.paid));
  const matches = useMemo(() => {
    const n = q.trim().toLowerCase();
    return students.filter((s) => s.status !== 'inactive' && (!n || (s.full_name + ' ' + s.phone).toLowerCase().includes(n))).sort((a, b) => bal(b) - bal(a)).slice(0, 6);
  }, [students, q]);

  const pick = (s) => { setSel(s); setAmount(bal(s) > 0 ? String(bal(s)) : ''); };
  const save = async (e) => {
    e.preventDefault();
    if (!sel || !(Number(amount) > 0)) return;
    setBusy(true);
    try {
      await insertPayment({ student_id: sel.id, amount: Number(amount), method, note: note.trim() || null });
      toast.success(t.msg.paymentAdded);
      onSaved();
      onClose();
    } catch { toast.error(t.msg.genericError); } finally { setBusy(false); }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-0 backdrop-blur-sm sm:items-center sm:p-4" onClick={onClose}>
      <form onSubmit={save} className="pop flex max-h-[92vh] w-full max-w-md flex-col rounded-t-2xl border border-line bg-white shadow-2xl sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <h3 className="text-lg font-semibold">{p.record}</h3>
          <button type="button" onClick={onClose} className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100" aria-label={t.close}><X size={18} /></button>
        </div>
        <div className="space-y-4 overflow-y-auto px-6 py-5">
          {!sel ? (
            <div>
              <span className="mb-1 block text-xs font-medium text-slate-500">{p.pickStudent}</span>
              <div className="relative">
                <Search size={15} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder={p.searchStudent} className={inputCls + ' ps-9'} />
              </div>
              <div className="mt-2 divide-y divide-line rounded-xl border border-line">
                {matches.length === 0 && <p className="p-3 text-sm text-slate-500">{p.noMatch}</p>}
                {matches.map((s) => (
                  <button type="button" key={s.id} onClick={() => pick(s)} className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-start transition-colors hover:bg-slate-50">
                    <span><span className="block text-sm font-medium">{s.full_name}</span><span className="block text-xs text-slate-500">{s.track}</span></span>
                    <span className={'text-xs font-semibold ' + (bal(s) > 0 ? 'text-rose-600' : 'text-emerald-600')}>{bal(s) > 0 ? fmt(bal(s)) : p.paid}</span>
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <div className="flex items-center justify-between gap-3 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-3">
              <div><div className="text-sm font-semibold">{sel.full_name}</div><div className="text-xs text-slate-600">{sel.track} · {p.balanceLeft}: {fmt(bal(sel))}</div></div>
              <button type="button" onClick={() => setSel(null)} className="text-xs font-semibold text-brand hover:underline">{p.change}</button>
            </div>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block"><span className="mb-1 block text-xs font-medium text-slate-500">{t.st.amount}</span><input type="number" min="1" step="any" value={amount} onChange={(e) => setAmount(e.target.value)} className={inputCls} /></label>
            <Select label={t.st.method} value={method} onChange={setMethod}>{METHODS.map((m) => <option key={m} value={m}>{t.st[m]}</option>)}</Select>
          </div>
          <label className="block"><span className="mb-1 block text-xs font-medium text-slate-500">{p.noteL}</span><input value={note} maxLength={120} onChange={(e) => setNote(e.target.value)} placeholder={p.notePh} className={inputCls} /></label>
        </div>
        <div className="flex gap-2 border-t border-line px-6 py-4">
          <button type="button" onClick={onClose} className="flex-1 rounded-lg border border-line bg-white px-4 py-2.5 text-sm font-medium transition-colors hover:bg-slate-50 sm:flex-none">{t.st.cancel}</button>
          <button type="submit" disabled={busy || !sel || !(Number(amount) > 0)} className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-brand px-4 py-2.5 text-sm font-semibold text-white shadow-sm shadow-brand/30 transition-all hover:bg-indigo-600 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-400 disabled:shadow-none">
            {busy ? <Loader size={16} className="animate-spin" /> : <Check size={16} />}{p.saveBtn}
          </button>
        </div>
      </form>
    </div>
  );
}

function ConfirmDelete({ pay, onCancel, onConfirm, busy }) {
  const { t, fmt } = useLang();
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-4 backdrop-blur-sm sm:items-center" onClick={onCancel}>
      <div className="pop w-full max-w-sm rounded-2xl border border-line bg-white p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex h-11 w-11 items-center justify-center rounded-full bg-rose-50 text-rose-600"><Trash2 size={20} /></div>
        <h3 className="mt-4 text-lg font-semibold">{t.pay.deleteTitle}</h3>
        <p className="mt-1 text-sm font-medium">{pay.students?.full_name} · {fmt(pay.amount)}</p>
        <p className="mt-2 text-sm text-slate-500">{t.pay.deleteBody}</p>
        <div className="mt-6 flex gap-2">
          <button onClick={onCancel} className="flex-1 rounded-lg border border-line bg-white px-4 py-2 text-sm font-medium transition-colors hover:bg-slate-50">{t.st.cancel}</button>
          <button onClick={onConfirm} disabled={busy} className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-rose-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-rose-700 disabled:opacity-70">{busy ? <Loader size={15} className="animate-spin" /> : <Trash2 size={15} />}{t.st.remove}</button>
        </div>
      </div>
    </div>
  );
}

export default function Payments() {
  const { t, fmt } = useLang();
  const toast = useToast();
  const p = t.pay;
  const { data, loading, error, reload } = useLive(paymentsPageData, TABLES);
  const [range, setRange] = useState(0);
  const [method, setMethod] = useState('all');
  const [q, setQ] = useState('');
  const [limit, setLimit] = useState(PAGE);
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState(null);
  const [busy, setBusy] = useState(false);

  const list = useMemo(() => {
    if (!data) return [];
    const from = since(range).getTime();
    const n = q.trim().toLowerCase();
    return data.payments.filter((x) => new Date(x.paid_at).getTime() >= from && (method === 'all' || x.method === method) && (!n || (x.students?.full_name || '').toLowerCase().includes(n)));
  }, [data, range, method, q]);
  const total = list.reduce((a, x) => a + Number(x.amount), 0);
  const owed = data ? data.students.filter((s) => s.status !== 'inactive').reduce((a, s) => a + Math.max(0, Number(s.tuition_fee) - Number(s.paid)), 0) : 0;
  const dfmt = new Intl.DateTimeFormat(t.locale, { day: 'numeric', month: 'short', year: 'numeric' });

  const confirmDelete = async () => {
    setBusy(true);
    try { await deletePayment(deleting.id); toast.success(p.deleted); setDeleting(null); reload(); } catch { toast.error(t.msg.genericError); } finally { setBusy(false); }
  };
  const exportCsv = () => {
    const rows = [['Date', 'Student', 'Track', 'Method', 'Amount (MAD)', 'Note']];
    list.forEach((x) => rows.push([x.paid_at.slice(0, 10), x.students?.full_name || '', x.students?.track || '', x.method, x.amount, x.note || '']));
    const csv = rows.map((r) => r.map((v) => '"' + String(v).replace(/"/g, '""') + '"').join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
    a.download = 'atlas-payments.csv';
    a.click();
    URL.revokeObjectURL(a.href);
    toast.success(t.msg.exported);
  };

  const cards = [
    { Icon: Wallet, label: p.collected, value: fmt(total) },
    { Icon: Receipt, label: p.count, value: list.length },
    { Icon: TrendingUp, label: p.average, value: fmt(list.length ? total / list.length : 0) },
    { Icon: Clock, label: p.outstanding, value: fmt(owed) }
  ];

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-2xl font-semibold tracking-tight">{p.title}</h1><p className="mt-1 text-sm text-slate-500">{p.sub}</p></div>
        <div className="flex gap-2">
          <button onClick={exportCsv} disabled={!list.length} className="inline-flex items-center gap-2 rounded-lg border border-line bg-white px-4 py-2 text-sm font-medium transition-colors hover:bg-slate-50 disabled:opacity-50"><Download size={16} />{t.export}</button>
          <button onClick={() => setAdding(true)} disabled={!data} className="inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white shadow-sm shadow-brand/30 transition-all hover:-translate-y-px hover:bg-indigo-600 hover:shadow-md disabled:opacity-60"><Plus size={16} />{p.record}</button>
        </div>
      </div>

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map((c, i) => (
          <Card key={i} className="p-5">
            <div className="flex items-center justify-between"><span className="text-sm font-medium text-slate-500">{c.label}</span><span className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-50 text-brand"><c.Icon size={18} /></span></div>
            {loading && !data ? <Skeleton className="mt-3 h-8 w-32" /> : <div className="mt-3 text-2xl font-semibold tracking-tight">{c.value}</div>}
          </Card>
        ))}
      </section>

      <Card className="p-4">
        <div className="flex flex-wrap items-end gap-3">
          <div className="relative min-w-[14rem] flex-[2]">
            <Search size={15} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={q} onChange={(e) => { setQ(e.target.value); setLimit(PAGE); }} placeholder={p.searchPh} className="w-full rounded-lg border border-line bg-canvas py-2 ps-9 pe-3 text-sm outline-none transition-all placeholder:text-slate-400 focus:border-brand focus:bg-white focus:ring-4 focus:ring-brand/10" />
          </div>
          <Select className="min-w-[9rem] flex-1" label={p.rangeL} value={range} onChange={(v) => { setRange(Number(v)); setLimit(PAGE); }}>{p.ranges.map((r, i) => <option key={i} value={i}>{r}</option>)}</Select>
          <Select className="min-w-[9rem] flex-1" label={p.methodL} value={method} onChange={(v) => { setMethod(v); setLimit(PAGE); }}>
            <option value="all">{p.allMethods}</option>{METHODS.map((m) => <option key={m} value={m}>{t.st[m]}</option>)}
          </Select>
        </div>
      </Card>

      {loading && !data ? (
        <Card className="space-y-3 p-6">{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-11 w-full" />)}</Card>
      ) : error && !data ? (
        <Card className="mx-auto max-w-md p-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-rose-50 text-rose-600"><AlertTriangle size={22} /></div>
          <p className="mt-4 font-medium">{t.msg.loadError}</p>
          <button onClick={reload} className="mt-4 inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-indigo-600"><RefreshCw size={15} />{t.msg.retry}</button>
        </Card>
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[720px] text-sm">
              <thead><tr className="bg-canvas text-xs font-medium uppercase tracking-wide text-slate-500">
                {[p.colDate, p.colStudent, p.methodL, p.colNote, p.colAmount, ''].map((c, i) => <th key={i} className={'px-5 py-3 font-medium sm:px-6 ' + (i === 4 ? 'text-end' : 'text-start')}>{c}</th>)}
              </tr></thead>
              <tbody className="divide-y divide-line">
                {list.slice(0, limit).map((x) => (
                  <tr key={x.id} className="transition-colors hover:bg-slate-50/70">
                    <td className="whitespace-nowrap px-5 py-3 text-slate-500 sm:px-6">{dfmt.format(new Date(x.paid_at))}</td>
                    <td className="px-5 py-3 sm:px-6"><div className="font-medium">{x.students?.full_name || '—'}</div><div className="text-xs text-slate-500">{x.students?.track}</div></td>
                    <td className="px-5 py-3 sm:px-6"><span className={'rounded-full px-2.5 py-1 text-xs font-medium ' + METHOD_STYLE[x.method]}>{t.st[x.method]}</span></td>
                    <td className="max-w-[14rem] truncate px-5 py-3 text-slate-500 sm:px-6">{x.note || '—'}</td>
                    <td className="px-5 py-3 text-end font-semibold sm:px-6">{fmt(x.amount)}</td>
                    <td className="px-5 py-3 text-end sm:px-6"><button onClick={() => setDeleting(x)} title={t.st.remove} aria-label={t.st.remove} className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600"><Trash2 size={15} /></button></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {list.length === 0 && <div className="p-10 text-center text-sm text-slate-500">{p.empty}</div>}
          </div>
          {list.length > limit && <div className="border-t border-line p-3 text-center"><button onClick={() => setLimit((l) => l + PAGE)} className="rounded-lg px-4 py-2 text-sm font-medium text-brand transition-colors hover:bg-indigo-50">{t.st.more} ({list.length - limit})</button></div>}
        </Card>
      )}

      {adding && <RecordModal students={data.students} onClose={() => setAdding(false)} onSaved={reload} />}
      {deleting && <ConfirmDelete pay={deleting} busy={busy} onCancel={() => setDeleting(null)} onConfirm={confirmDelete} />}
    </>
  );
}
