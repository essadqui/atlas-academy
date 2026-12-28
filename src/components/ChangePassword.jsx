import { useState } from 'react';
import { Loader, X, Check } from 'lucide-react';
import { btnGhost, btnPrimary, inputCls } from './formKit';
import { studentChangePassword } from '../lib/db';
import { useLang } from '../lib/lang';

/** student: changes their own password (current one required) */
export default function ChangePassword({ token, studentId, onClose }) {
  const { t } = useLang();
  const a = t.cp;
  const [cur, setCur] = useState(''); const [nw, setNw] = useState(''); const [again, setAgain] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [done, setDone] = useState(false);
  const submit = async (e) => {
    e.preventDefault(); setErr('');
    const flat = nw.toLowerCase().replace(/[\s-]/g, '');
    if (flat.length < 8 || /^\d+$/.test(flat)) return setErr(a.weak);
    if (nw !== again) return setErr(a.mismatch);
    setBusy(true);
    try { await studentChangePassword(token, cur, nw, studentId); setDone(true); }
    catch (x) {
      const m = String(x?.message || '');
      setErr(/wrong_password/.test(m) ? a.wrong : /weak_password/.test(m) ? a.weak : /too_many/.test(m) ? a.many : a.generic);
    } finally { setBusy(false); }
  };
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-0 backdrop-blur-sm sm:items-center sm:p-4" onClick={onClose}>
      <form role="dialog" aria-label={a.title} onSubmit={submit} className="pop w-full max-w-sm rounded-t-2xl border border-line bg-white p-6 shadow-2xl sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between"><h3 className="text-lg font-semibold">{a.title}</h3><button type="button" onClick={onClose} aria-label={a.close} className="rounded-md p-1 text-slate-400 hover:bg-slate-100"><X size={18} /></button></div>
        {done ? (
          <div className="mt-4 text-sm"><p className="flex items-center gap-2 rounded-lg bg-emerald-50 p-3 font-medium text-emerald-800"><Check size={16} />{a.done}</p><div className="mt-4 text-end"><button type="button" onClick={onClose} className={btnPrimary}>{a.close}</button></div></div>
        ) : (
          <div className="mt-4 space-y-3 text-sm">
            <label className="block"><span className="mb-1 block font-medium">{a.current}</span><input type="password" autoComplete="current-password" value={cur} onChange={(e) => setCur(e.target.value)} className={inputCls} /></label>
            <label className="block"><span className="mb-1 block font-medium">{a.next}</span><input type="password" autoComplete="new-password" value={nw} onChange={(e) => setNw(e.target.value)} className={inputCls} /><span className="mt-1 block text-xs text-slate-500">{a.rule}</span></label>
            <label className="block"><span className="mb-1 block font-medium">{a.again}</span><input type="password" autoComplete="new-password" value={again} onChange={(e) => setAgain(e.target.value)} className={inputCls} /></label>
            {err && <p role="alert" className="text-rose-700">{err}</p>}
            <div className="flex justify-end gap-2"><button type="button" onClick={onClose} className={btnGhost}>{a.cancel}</button>
              <button type="submit" disabled={busy || !cur || !nw || !again} className={btnPrimary}>{busy && <Loader size={15} className="animate-spin" />}{a.save}</button></div>
          </div>
        )}
      </form>
    </div>
  );
}
