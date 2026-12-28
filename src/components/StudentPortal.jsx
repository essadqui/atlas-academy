import { useCallback, useEffect, useState } from 'react';
import { Phone, KeyRound, Loader, LogOut, AlertTriangle, ShieldCheck } from 'lucide-react';
import { Card } from './ui';
import { ProgressView } from './StudentProgress';
import { btnPrimary, btnGhost, inputCls } from './formKit';
import { studentLoginStart, studentLoginVerify, studentMe } from '../lib/db';
import { useLang } from '../lib/lang';
import { studentStore } from '../lib/studentStore';
import { navigate } from '../lib/router';
import ChangePassword from './ChangePassword';

const PHONE = /^\+?[0-9 ()-]{8,20}$/;
const store = studentStore;

/** The student's own page: phone number + a 6-digit code sent on WhatsApp, then their progress */
export default function StudentPortal() {
  const { t } = useLang();
  const a = t.pp;
  const [token, setToken] = useState(store.get);
  const [step, setStep] = useState('phone');            // phone | code
  const [phone, setPhone] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [view, setView] = useState(null);                // { students, progress }
  const [sid, setSid] = useState(null);

  const explain = (e) => {
    const m = String(e?.message || '');
    if (/invalid_phone/.test(m)) return a.errPhone;
    if (/invalid_code/.test(m)) return a.errCode;
    if (/wrong_code/.test(m)) return a.errWrong;
    if (/too_many/.test(m)) return a.errMany;
    if (/send_failed/.test(m)) return a.errSend;
    if (/whatsapp_not_configured|server_not_configured/.test(m)) return a.errNoWa;
    if (e?.status === 404 || /api_404/.test(m)) return a.errNoApi;
    return a.errGeneric;
  };

  const load = useCallback(async (tok, id) => {
    try { setView(await studentMe(tok, id)); setErr(''); }
    catch (e) { if (e?.status === 401) { store.set(''); setToken(''); setView(null); setErr(a.errSession); } else setErr(explain(e)); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { if (token) load(token, sid); }, [token, sid, load]);

  const send = async () => {
    if (!PHONE.test(phone.trim())) return setErr(a.errPhone);
    setBusy(true); setErr('');
    try { await studentLoginStart(phone.trim()); setStep('code'); setCode(''); } catch (e) { setErr(explain(e)); } finally { setBusy(false); }
  };
  const verify = async () => {
    if (!/^\d{6}$/.test(code.trim())) return setErr(a.errCode);
    setBusy(true); setErr('');
    try { const r = await studentLoginVerify(phone.trim(), code.trim()); store.set(r.token); setSid(null); setToken(r.token); } catch (e) { setErr(explain(e)); } finally { setBusy(false); }
  };
  const [changing, setChanging] = useState(false);
  const logout = () => { store.set(''); setToken(''); setView(null); setStep('phone'); setCode(''); setSid(null); setErr(''); };

  if (token) {
    if (!view) return <div className="mx-auto max-w-md pt-10 text-center text-sm text-slate-500">{err ? <p role="alert" className="text-rose-700">{err}</p> : <><Loader className="mx-auto mb-3 animate-spin text-brand" size={22} />{a.loading}</>}{err && <button onClick={logout} className={btnGhost + ' mt-4'}>{a.logout}</button>}</div>;
    const top = (
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <div className="flex flex-wrap items-center gap-2">
          {view.students.length > 1 ? (<><span className="text-sm text-slate-500">{a.child}</span><select value={view.progress.student.id} onChange={(e) => setSid(e.target.value)} className={inputCls + ' !w-auto'} aria-label={a.child}>{view.students.map((s) => <option key={s.id} value={s.id}>{s.full_name}</option>)}</select></>)
            : <span className="text-sm text-slate-500">{a.hello} {view.progress.student.full_name.split(' ')[0]}</span>}
        </div>
        <div className="flex gap-2">
          <button onClick={() => setChanging(true)} className={btnGhost}><KeyRound size={15} />{t.cp.open}</button>
          <button onClick={logout} className={btnGhost}><LogOut size={15} />{a.logout}</button>
        </div>
      </div>
    );
    return (<><ProgressView d={view.progress} top={top} />{changing && <ChangePassword token={token} studentId={view.progress.student.id} onClose={() => setChanging(false)} />}</>);
  }

  return (
    <div className="mx-auto max-w-md">
      <Card className="overflow-hidden">
        <div className="border-b border-line bg-gradient-to-br from-indigo-50 via-white to-white p-6">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand text-white shadow-sm shadow-brand/30"><KeyRound size={20} /></div>
          <h1 className="mt-4 text-2xl font-semibold tracking-tight">{a.title}</h1>
          <p className="mt-1 text-sm text-slate-500">{a.sub}</p>
        </div>
        <form className="space-y-4 p-6" noValidate onSubmit={(e) => { e.preventDefault(); step === 'phone' ? send() : verify(); }}>
          {step === 'phone' ? (
            <label className="block"><span className="text-sm font-medium text-slate-700">{a.phone}</span>
              <div className="relative mt-1.5"><Phone size={16} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-slate-400" /><input type="tel" dir="ltr" autoComplete="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder={a.phonePh} className={inputCls + ' ps-9 text-start'} /></div></label>
          ) : (
            <>
              <p className="text-sm text-slate-600">{a.codeHelp.replace('{phone}', phone.trim())}</p>
              <label className="block"><span className="text-sm font-medium text-slate-700">{a.code}</span>
                <input inputMode="numeric" autoComplete="one-time-code" dir="ltr" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} placeholder="000000" className={inputCls + ' mt-1.5 text-center text-xl tracking-[0.4em]'} /></label>
            </>
          )}
          {err && <div role="alert" className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-800"><AlertTriangle size={16} className="mt-0.5 shrink-0" />{err}</div>}
          <button type="submit" disabled={busy} className={btnPrimary + ' w-full'}>{busy && <Loader size={15} className="animate-spin" />}{step === 'phone' ? a.send : a.verify}</button>
          {step === 'code' && <div className="flex flex-wrap justify-between gap-2 text-sm"><button type="button" onClick={() => { setStep('phone'); setErr(''); }} className="font-medium text-brand hover:underline">{a.change}</button><button type="button" disabled={busy} onClick={send} className="font-medium text-brand hover:underline">{a.resend}</button></div>}
          <button type="button" onClick={() => navigate('/')} className="text-sm font-medium text-brand hover:underline">{a.usePassword}</button>
          <p className="flex items-center gap-1.5 text-xs text-slate-400"><ShieldCheck size={13} />{a.privacy}</p>
        </form>
      </Card>
    </div>
  );
}
