import { useEffect, useState } from 'react';
import { KeyRound, Loader, Copy, Printer, MessageCircle, X } from 'lucide-react';
import { btnGhost, btnPrimary, inputCls } from './formKit';
import { classPasswordCounts, classSetPasswords, fetchSessions } from '../lib/db';
import { useLive } from '../lib/useLive';
import { useToast } from '../lib/toast';
import { useLang } from '../lib/lang';
import { useCenter } from '../lib/center';
import { toWhatsAppNumber } from '../lib/phone';

const loadSessions = () => fetchSessions();

/** staff: passwords for a whole class. They are shown ONCE (only a hash is stored): copy, print or send on WhatsApp. */
export default function BulkPasswords({ onClose }) {
  const { t } = useLang();
  const a = t.bp;
  const center = useCenter();
  const toast = useToast();
  const { data: sessions } = useLive(loadSessions, ['timetable_sessions']);
  const [sid, setSid] = useState('');                 // '' = every student
  const [onlyMissing, setOnlyMissing] = useState(true);
  const [counts, setCounts] = useState(null);
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { setCounts(null); classPasswordCounts(sid || null).then(setCounts).catch(() => setCounts({ total: 0, without_password: 0 })); }, [sid]);

  const n = counts ? (onlyMissing ? counts.without_password : counts.total) : 0;
  const make = async () => {
    setBusy(true); setErr('');
    try { setRows(await classSetPasswords(sid || null, onlyMissing)); } catch { setErr(a.error); } finally { setBusy(false); }
  };
  const cls = (sessions || []).find((s) => s.id === sid);
  const title = cls ? `${cls.title}${cls.teacher ? ' · ' + cls.teacher : ''}` : a.allStudents;
  const url = window.location.origin + '/';
  const msg = (r) => a.msg.split('{name}').join(r.full_name).replace('{centre}', center.name).replace('{url}', url).replace('{pw}', r.password);
  const copyAll = async () => {
    const text = rows.map((r) => `${r.full_name}\t${r.password}`).join('\n');
    try { await navigator.clipboard.writeText(text); toast.success(a.copied); } catch { /* clipboard blocked */ }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-0 backdrop-blur-sm sm:items-center sm:p-4 print:hidden" onClick={onClose}>
      <div role="dialog" aria-label={a.title} className="pop max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-t-2xl border border-line bg-white p-6 shadow-2xl sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3">
          <div><h3 className="text-lg font-semibold">{a.title}</h3><p className="mt-0.5 text-sm text-slate-500">{a.sub}</p></div>
          <button onClick={onClose} aria-label={a.close} className="rounded-md p-1 text-slate-400 hover:bg-slate-100"><X size={18} /></button>
        </div>

        {!rows ? (
          <div className="mt-5 space-y-4 text-sm">
            <label className="block"><span className="mb-1 block font-medium">{a.pickClass}</span>
              <select value={sid} onChange={(e) => setSid(e.target.value)} className={inputCls} aria-label={a.pickClass}>
                <option value="">{a.allStudents}</option>
                {(sessions || []).map((s) => <option key={s.id} value={s.id}>{s.title}{s.teacher ? ' · ' + s.teacher : ''}</option>)}
              </select>
            </label>
            <label className="flex items-start gap-2"><input type="checkbox" checked={onlyMissing} onChange={(e) => setOnlyMissing(e.target.checked)} className="mt-0.5" />
              <span><b>{a.onlyMissing}</b><span className="block text-xs text-slate-500">{a.onlyMissingHint}</span></span></label>
            <p className="rounded-lg bg-slate-50 p-3 text-slate-600">{counts ? a.count.replace('{n}', n).replace('{total}', counts.total) : <Loader size={14} className="animate-spin" />}</p>
            {!onlyMissing && n > 0 && <p className="text-xs text-amber-700">{a.resetWarn}</p>}
            {err && <p role="alert" className="text-rose-700">{err}</p>}
            <div className="flex justify-end gap-2">
              <button onClick={onClose} className={btnGhost}>{a.close}</button>
              <button onClick={make} disabled={busy || !counts || n === 0} className={btnPrimary}>{busy ? <Loader size={15} className="animate-spin" /> : <KeyRound size={15} />}{a.generate}</button>
            </div>
          </div>
        ) : (
          <div className="mt-5 text-sm">
            {rows.length === 0 ? <p className="text-slate-600">{a.none}</p> : (
              <>
                <p className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs font-medium text-emerald-800">{a.shownOnce.replace('{n}', rows.length)}</p>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button onClick={copyAll} className={btnGhost}><Copy size={14} />{a.copyAll}</button>
                  <button onClick={() => window.print()} className={btnGhost}><Printer size={14} />{a.print}</button>
                </div>
                <div className="mt-3 overflow-hidden rounded-xl border border-line">
                  <table className="w-full text-start">
                    <thead className="bg-slate-50 text-xs text-slate-500"><tr><th className="px-3 py-2 text-start font-medium">{a.colName}</th><th className="px-3 py-2 text-start font-medium">{a.colPass}</th><th className="px-3 py-2" /></tr></thead>
                    <tbody>{rows.map((r) => {
                      const wa = toWhatsAppNumber(r.phone || '');
                      return (
                        <tr key={r.student_id} className="border-t border-line">
                          <td className="px-3 py-2">{r.full_name}</td>
                          <td className="px-3 py-2 font-mono font-semibold tracking-wider" dir="ltr">{r.password}</td>
                          <td className="px-3 py-2 text-end">{wa && <a href={'https://wa.me/' + wa + '?text=' + encodeURIComponent(msg(r))} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700 hover:underline"><MessageCircle size={13} />{a.whatsapp}</a>}</td>
                        </tr>);
                    })}</tbody>
                  </table>
                </div>
              </>
            )}
            <div className="mt-4 text-end"><button onClick={onClose} className={btnGhost}>{a.close}</button></div>
          </div>
        )}
      </div>

      {/* printable list: one slip per student, to cut out and hand over */}
      {rows && rows.length > 0 && (
        <div className="print-only" aria-hidden="true">
          <h1 style={{ fontSize: 20, fontWeight: 700 }}>{center.name}</h1>
          <p style={{ color: '#475569', marginTop: 2 }}>{a.printTitle} · {title}</p>
          <p style={{ margin: '6px 0 12px', fontSize: 12 }}>{a.printHow.replace('{url}', url)}</p>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
            {rows.map((r) => (
              <div key={r.student_id} style={{ border: '1px dashed #94A3B8', borderRadius: 6, padding: '8px 10px', breakInside: 'avoid' }}>
                <div style={{ fontWeight: 600 }}>{r.full_name}</div>
                <div style={{ fontSize: 11, color: '#64748B' }}>{a.colPass}</div>
                <div style={{ fontFamily: 'monospace', fontSize: 18, letterSpacing: 2, fontWeight: 700 }} dir="ltr">{r.password}</div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
