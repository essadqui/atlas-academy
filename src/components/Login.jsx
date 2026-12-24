import { useState } from 'react';
import { Mail, Lock, Eye, EyeOff, Languages, AlertTriangle, ArrowRight, Loader, CheckCircle2, ShieldCheck } from 'lucide-react';
import { useLang } from '../lib/lang';
import { useAuth } from '../lib/auth';
import { useToast } from '../lib/toast';
import LangSwitch from './LangSwitch';
import { useCenter } from '../lib/center';

export default function Login({ go }) {
  const { t, lang, setLang } = useLang();
  const { signIn, denied, configured } = useAuth();
  const toast = useToast();
  const center = useCenter();
  const a = t.auth;
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e) => {
    e.preventDefault();
    if (!email.trim() || !password) { setError(a.emailReq); return; }
    setBusy(true);
    setError('');
    try {
      await signIn(email.trim(), password);
      toast.success(a.welcome);
    } catch {
      setError(a.invalid);
    } finally {
      setBusy(false);
    }
  };

  const inp = 'w-full rounded-lg border border-line bg-white py-2.5 ps-10 pe-3 text-sm outline-none transition-all placeholder:text-slate-400 hover:border-slate-300 focus:border-brand focus:ring-4 focus:ring-brand/10';
  const msg = error || (denied === 'error' ? a.checkFail : denied ? a.notStaff : '');

  return (
    <div className="grid min-h-screen font-sans lg:grid-cols-2">
      {/* brand panel */}
      <aside className="relative hidden overflow-hidden bg-gradient-to-br from-brand via-indigo-600 to-violet-600 p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="absolute -end-24 -top-24 h-80 w-80 rounded-full bg-white/10 blur-3xl"></div>
        <div className="absolute -bottom-32 -start-16 h-96 w-96 rounded-full bg-violet-400/20 blur-3xl"></div>
        <div className="relative flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/15 ring-1 ring-white/30"><Languages size={20} /></div>
          <span className="text-lg font-semibold">{center.name}</span>
        </div>
        <div className="relative max-w-md">
          <h2 className="text-4xl font-semibold leading-tight tracking-tight">{a.heroTitle}</h2>
          <p className="mt-4 text-indigo-100">{a.heroSub}</p>
          <ul className="mt-8 space-y-3">
            {a.bullets.map((b) => (
              <li key={b} className="flex items-center gap-3 text-sm text-indigo-50"><CheckCircle2 size={18} className="shrink-0 text-indigo-200" />{b}</li>
            ))}
          </ul>
        </div>
        <p className="relative text-xs text-indigo-200">{center.city}</p>
      </aside>

      {/* form */}
      <main className="flex flex-col bg-canvas">
        <div className="flex items-center justify-between px-6 py-5 sm:px-10">
          <div className="flex items-center gap-2 lg:invisible">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand text-white"><Languages size={16} /></div>
            <span className="text-sm font-semibold">{center.name}</span>
          </div>
          <LangSwitch lang={lang} setLang={setLang} />
        </div>
        <div className="flex flex-1 items-center justify-center px-6 pb-10 sm:px-10">
          <div className="w-full max-w-sm">
            <div className="rounded-2xl border border-line bg-white p-7 shadow-sm shadow-slate-900/5">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-brand"><ShieldCheck size={13} />{a.staffOnly}</span>
              <h1 className="mt-4 text-2xl font-semibold tracking-tight">{a.title}</h1>
              <p className="mt-1 text-sm text-slate-500">{a.sub}</p>

              {!configured && (
                <div className="mt-5 flex gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800"><AlertTriangle size={16} className="mt-0.5 shrink-0" />{a.setup}</div>
              )}

              <form onSubmit={submit} className="mt-6 space-y-4" noValidate>
                <label className="block">
                  <span className="mb-1.5 block text-sm font-medium text-slate-700">{a.email}</span>
                  <div className="relative">
                    <Mail size={16} className="pointer-events-none absolute start-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input type="email" autoComplete="username" dir="ltr" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={a.emailPh} className={inp + ' text-start'} disabled={!configured || busy} />
                  </div>
                </label>
                <label className="block">
                  <span className="mb-1.5 block text-sm font-medium text-slate-700">{a.password}</span>
                  <div className="relative">
                    <Lock size={16} className="pointer-events-none absolute start-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                    <input type={show ? 'text' : 'password'} autoComplete="current-password" dir="ltr" value={password} onChange={(e) => setPassword(e.target.value)} className={inp + ' pe-10 text-start'} disabled={!configured || busy} />
                    <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? a.hidePw : a.showPw} className="absolute end-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-slate-400 transition-colors hover:text-ink">
                      {show ? <EyeOff size={16} /> : <Eye size={16} />}
                    </button>
                  </div>
                </label>

                {msg && (
                  <div role="alert" className="pop flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm font-medium text-rose-800"><AlertTriangle size={16} className="mt-0.5 shrink-0" />{msg}</div>
                )}

                <button type="submit" disabled={!configured || busy} className={'flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold transition-all ' + (configured && !busy ? 'bg-brand text-white shadow-sm shadow-brand/30 hover:-translate-y-px hover:bg-indigo-600 hover:shadow-md' : 'cursor-not-allowed bg-slate-100 text-slate-400')}>
                  {busy ? <><Loader size={16} className="animate-spin" />{a.signingIn}</> : <>{a.signIn}<ArrowRight size={16} className="rtl:-scale-x-100" /></>}
                </button>
              </form>
            </div>

            <button onClick={() => go('/test')} className="mt-5 flex w-full items-center justify-center gap-2 rounded-xl border border-line bg-white px-4 py-3 text-sm font-medium text-slate-700 transition-all hover:-translate-y-px hover:border-indigo-300 hover:text-brand">
              {a.testCta}<ArrowRight size={15} className="rtl:-scale-x-100" />
            </button>
          </div>
        </div>
      </main>
    </div>
  );
}
