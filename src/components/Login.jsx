import { useState } from 'react';
import CenterLogo from './CenterLogo';
import { Mail, Lock, Eye, EyeOff, Languages, AlertTriangle, ArrowRight, Loader, CheckCircle2, ShieldCheck } from 'lucide-react';
import { useLang } from '../lib/lang';
import { studentPasswordLogin } from '../lib/db';
import { studentStore } from '../lib/studentStore';
import { navigate } from '../lib/router';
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
  const [who, setWho] = useState('staff');            // staff | student
  const [sName, setSName] = useState('');
  const [sPass, setSPass] = useState('');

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

  const studentSubmit = async (e) => {
    e.preventDefault();
    if (sName.trim().length < 2 || sPass.length < 4) { setError(t.sl.missing); return; }
    setBusy(true); setError('');
    try {
      const r = await studentPasswordLogin(sName.trim(), sPass);
      studentStore.set(r.token);
      navigate('/me');
    } catch (err) {
      const m = String(err?.message || '');
      setError(/too_many/.test(m) ? t.sl.many : err?.status === 404 || /api_404/.test(m) ? t.sl.noApi : err?.status === 401 || /wrong_login/.test(m) ? t.sl.wrong : /migration_missing/.test(m) ? t.sl.errMigration : /server_not_configured|server_key_invalid/.test(m) ? t.sl.errServer : t.sl.errGeneric + (err?.detail ? ' (' + err.detail + ')' : ' (' + m.slice(0, 60) + ')'));
    } finally { setBusy(false); }
  };
  const switchTo = (w) => { setWho(w); setError(''); };

  const inp = 'w-full rounded-lg border border-line bg-white py-2.5 ps-10 pe-3 text-sm outline-none transition-all placeholder:text-slate-400 hover:border-slate-300 focus:border-brand focus:ring-4 focus:ring-brand/10';
  const msg = error || (denied === 'error' ? a.checkFail : denied ? a.notStaff : '');

  return (
    <div className="grid min-h-screen font-sans lg:grid-cols-2">
      {/* brand panel */}
      <aside className="relative hidden overflow-hidden bg-gradient-to-br from-brand via-indigo-600 to-violet-600 p-12 text-white lg:flex lg:flex-col lg:justify-between">
        <div className="absolute -end-24 -top-24 h-80 w-80 rounded-full bg-white/10 blur-3xl"></div>
        <div className="absolute -bottom-32 -start-16 h-96 w-96 rounded-full bg-violet-400/20 blur-3xl"></div>
        <div className="relative flex items-center gap-3">
          <CenterLogo size="h-10 w-10" icon={20} rounded="rounded-xl" fallback="bg-white/15 ring-1 ring-white/30" />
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
            <CenterLogo size="h-8 w-8" icon={16} fallback="bg-brand text-white" />
            <span className="text-sm font-semibold">{center.name}</span>
          </div>
          <LangSwitch lang={lang} setLang={setLang} />
        </div>
        <div className="flex flex-1 items-center justify-center px-6 pb-10 sm:px-10">
          <div className="w-full max-w-sm">
            <div className="rounded-2xl border border-line bg-white p-7 shadow-sm shadow-slate-900/5">
              <div role="tablist" className="flex rounded-lg bg-slate-100 p-1 text-sm font-medium">
                {[['staff', t.sl.staff], ['student', t.sl.student]].map(([k, label]) => (
                  <button key={k} type="button" role="tab" aria-selected={who === k} onClick={() => switchTo(k)} className={'flex-1 rounded-md px-3 py-1.5 transition-colors ' + (who === k ? 'bg-white text-ink shadow-sm' : 'text-slate-500 hover:text-ink')}>{label}</button>
                ))}
              </div>
              {who === 'staff' && <span className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-brand"><ShieldCheck size={13} />{a.staffOnly}</span>}
              <h1 className="mt-4 text-2xl font-semibold tracking-tight">{who === 'staff' ? a.title : t.sl.title}</h1>
              <p className="mt-1 text-sm text-slate-500">{who === 'staff' ? a.sub : t.sl.sub}</p>

              {who === 'staff' && !configured && (
                <div className="mt-5 flex gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800"><AlertTriangle size={16} className="mt-0.5 shrink-0" />{a.setup}</div>
              )}

              {who === 'student' && (
                <form onSubmit={studentSubmit} className="mt-6 space-y-4" noValidate>
                  <label className="block">
                    <span className="mb-1.5 block text-sm font-medium text-slate-700">{t.sl.name}</span>
                    <input autoComplete="username" value={sName} onChange={(e) => setSName(e.target.value)} placeholder={t.sl.namePh} className={inp.replace('ps-10', 'ps-3')} disabled={busy} />
                  </label>
                  <label className="block">
                    <span className="mb-1.5 block text-sm font-medium text-slate-700">{t.sl.password}</span>
                    <div className="relative">
                      <Lock size={16} className="pointer-events-none absolute start-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                      <input type={show ? 'text' : 'password'} autoComplete="current-password" dir="ltr" value={sPass} onChange={(e) => setSPass(e.target.value)} className={inp + ' pe-10 text-start'} disabled={busy} />
                      <button type="button" onClick={() => setShow((x) => !x)} aria-label={show ? a.hidePw : a.showPw} className="absolute end-2 top-1/2 -translate-y-1/2 rounded-md p-1.5 text-slate-400 transition-colors hover:text-ink">{show ? <EyeOff size={16} /> : <Eye size={16} />}</button>
                    </div>
                  </label>
                  {error && <div role="alert" className="pop flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm font-medium text-rose-800"><AlertTriangle size={16} className="mt-0.5 shrink-0" />{error}</div>}
                  <button type="submit" disabled={busy} className={'flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold transition-all ' + (!busy ? 'bg-brand text-white shadow-sm shadow-brand/30 hover:-translate-y-px hover:bg-indigo-600 hover:shadow-md' : 'cursor-not-allowed bg-slate-100 text-slate-400')}>
                    {busy ? <><Loader size={16} className="animate-spin" />{a.signingIn}</> : <>{t.sl.signIn}<ArrowRight size={16} className="rtl:-scale-x-100" /></>}
                  </button>
                  <button type="button" onClick={() => navigate('/me')} className="w-full text-center text-sm font-medium text-brand hover:underline">{t.sl.codeLink}</button>
                </form>
              )}

              {who === 'staff' && <form onSubmit={submit} className="mt-6 space-y-4" noValidate>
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
              </form>}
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
