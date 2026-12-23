import { useCallback, useEffect, useState } from 'react';
import { X, Send, Loader, Phone, Plus, Power } from 'lucide-react';
import { StatusBadge, Skeleton } from './ui';
import { fetchStudentPayments, insertPayment, updateStudent } from '../lib/db';
import { useToast } from '../lib/toast';
import { useLang } from '../lib/lang';

export default function StudentModal({ student: s, onClose, onChanged }) {
  const { t, fmt } = useLang();
  const toast = useToast();
  const st = t.st;
  const [payments, setPayments] = useState(null);
  const [amount, setAmount] = useState('');
  const [method, setMethod] = useState('cash');
  const [busy, setBusy] = useState(false);

  const loadPayments = useCallback(() => fetchStudentPayments(s.id).then(setPayments).catch(() => setPayments([])), [s.id]);
  useEffect(() => { loadPayments(); }, [loadPayments]);

  const date = (d, opts) => new Intl.DateTimeFormat(t.locale, opts).format(new Date(d));
  const balance = Math.max(0, Number(s.tuition_fee) - Number(s.paid));
  const rows = [
    [t.enrolled, date(s.registered_at, { day: 'numeric', month: 'long', year: 'numeric' })],
    [st.phoneL, <span dir="ltr" key="p" className="inline-flex items-center gap-1.5"><Phone size={13} className="text-slate-400" />{s.phone}</span>],
    [t.tuition, fmt(s.tuition_fee)],
    [t.paidAmt, fmt(s.paid)],
    [t.balance, fmt(balance)],
    [st.statusL, st.statusMap[s.status]],
    [st.source, s.source === 'placement_test' ? st.fromTest : st.manual]
  ];

  const pay = async (e) => {
    e.preventDefault();
    const value = Number(amount);
    if (!(value > 0)) return;
    setBusy(true);
    try {
      await insertPayment({ student_id: s.id, amount: value, method });
      toast.success(t.msg.paymentAdded);
      setAmount('');
      await loadPayments();
      onChanged();
    } catch {
      toast.error(t.msg.genericError);
    } finally {
      setBusy(false);
    }
  };

  const toggle = async () => {
    try {
      await updateStudent(s.id, { status: s.status === 'inactive' ? 'active' : 'inactive' });
      toast.success(t.msg.studentUpdated);
      onChanged();
    } catch {
      toast.error(t.msg.genericError);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-0 backdrop-blur-sm sm:items-center sm:p-4" onClick={onClose}>
      <div className="pop flex max-h-[92vh] w-full max-w-md flex-col rounded-t-2xl border border-line bg-white shadow-2xl sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="overflow-y-auto p-6">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{t.details}</p>
              <h3 className="mt-1 text-lg font-semibold">{s.full_name}</h3>
              <p className="text-sm text-slate-500">{s.track}</p>
            </div>
            <button onClick={onClose} className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100" aria-label={t.close}><X size={18} /></button>
          </div>
          <div className="mt-4"><StatusBadge s={s.payment_status} label={t.status[s.payment_status]} /></div>
          <dl className="mt-5 divide-y divide-line rounded-xl border border-line">
            {rows.map(([k, v]) => <div key={k} className="flex justify-between gap-4 px-4 py-2.5 text-sm"><dt className="text-slate-500">{k}</dt><dd className="text-end font-semibold">{v}</dd></div>)}
          </dl>

          <h4 className="mt-6 text-sm font-semibold">{st.payments}</h4>
          <div className="mt-2 divide-y divide-line rounded-xl border border-line">
            {payments === null ? (
              <div className="space-y-2 p-3"><Skeleton className="h-4 w-full" /><Skeleton className="h-4 w-2/3" /></div>
            ) : payments.length === 0 ? (
              <p className="p-3 text-sm text-slate-500">{st.noPayments}</p>
            ) : payments.map((p) => (
              <div key={p.id} className="flex items-center justify-between px-4 py-2 text-sm">
                <span className="text-slate-500">{date(p.paid_at, { day: 'numeric', month: 'short', year: 'numeric' })} · {st[p.method]}</span>
                <span className="font-semibold">{fmt(p.amount)}</span>
              </div>
            ))}
          </div>

          <form onSubmit={pay} className="mt-4 flex flex-wrap items-end gap-2">
            <label className="min-w-[7rem] flex-1"><span className="mb-1 block text-xs font-medium text-slate-500">{st.amount}</span>
              <input type="number" min="1" step="any" value={amount} onChange={(e) => setAmount(e.target.value)} className="w-full rounded-lg border border-line bg-white px-3 py-2 text-sm outline-none transition-all focus:border-brand focus:ring-4 focus:ring-brand/10" /></label>
            <label className="w-32"><span className="mb-1 block text-xs font-medium text-slate-500">{st.method}</span>
              <select value={method} onChange={(e) => setMethod(e.target.value)} className="w-full rounded-lg border border-line bg-white px-3 py-2 text-sm outline-none transition-all focus:border-brand focus:ring-4 focus:ring-brand/10">
                <option value="cash">{st.cash}</option><option value="card">{st.card}</option><option value="transfer">{st.transfer}</option>
              </select></label>
            <button type="submit" disabled={busy || !(Number(amount) > 0)} className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3.5 py-2 text-sm font-semibold text-white transition-colors hover:bg-indigo-600 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400">
              {busy ? <Loader size={15} className="animate-spin" /> : <Plus size={15} />}{st.record}
            </button>
          </form>

          <div className="mt-6 flex flex-wrap gap-2 border-t border-line pt-4">
            <button onClick={toggle} className="inline-flex items-center gap-2 rounded-lg border border-line bg-white px-3.5 py-2 text-sm font-medium transition-colors hover:bg-slate-50"><Power size={15} />{s.status === 'inactive' ? st.reactivate : st.deactivate}</button>
            {s.payment_status !== 'Paid' && <a href={'tel:' + s.phone.replace(/\s/g, '')} className="inline-flex items-center gap-2 rounded-lg border border-line bg-white px-3.5 py-2 text-sm font-medium transition-colors hover:bg-slate-50"><Send size={15} />{t.remind}</a>}
          </div>
        </div>
      </div>
    </div>
  );
}
