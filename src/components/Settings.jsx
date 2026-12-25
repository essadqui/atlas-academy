import { useEffect, useState } from 'react';
import { ImagePlus, Building2, ShieldCheck, KeyRound, Languages, Loader, Check, Trash2, UserPlus, AlertTriangle, RefreshCw, LogOut } from 'lucide-react';
import { Card, Skeleton, Select } from './ui';
import LangSwitch from './LangSwitch';
import { useLive } from '../lib/useLive';
import { getCenterSettings, saveCenterSettings, fetchTeachers, listStaff, addStaff, removeStaff, changePassword, errKind } from '../lib/db';
import { useAuth } from '../lib/auth';
import { useCenter } from '../lib/center';
import { useToast } from '../lib/toast';
import { useLang } from '../lib/lang';
import { prepareLogo } from '../lib/logo';
import CenterLogo from './CenterLogo';

const inputCls = 'w-full rounded-lg border border-line bg-white px-3 py-2 text-sm outline-none transition-all placeholder:text-slate-400 hover:border-slate-300 focus:border-brand focus:ring-4 focus:ring-brand/10 disabled:bg-slate-50 disabled:text-slate-500';
const SETTINGS_TABLES = ['center_settings'];
const NO_TABLES = [];

function Section({ Icon, title, sub, children }) {
  return (
    <Card>
      <div className="flex items-start gap-3 border-b border-line px-5 py-4 sm:px-6">
        <span className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-brand"><Icon size={18} /></span>
        <div><h2 className="text-base font-semibold">{title}</h2>{sub && <p className="mt-0.5 text-sm text-slate-500">{sub}</p>}</div>
      </div>
      <div className="p-5 sm:p-6">{children}</div>
    </Card>
  );
}

function Profile({ admin }) {
  const { t } = useLang();
  const toast = useToast();
  const center = useCenter();
  const s = t.set;
  const { data, loading, error, reload } = useLive(getCenterSettings, SETTINGS_TABLES);
  const [f, setF] = useState(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (data) setF({ name: data.name || '', city: data.city || '', phone: data.phone || '', email: data.email || '', address: data.address || '' }); }, [data]);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const [logoBusy, setLogoBusy] = useState(false);
  const changeLogo = async (file, remove = false) => {
    setLogoBusy(true);
    try {
      const logo = remove ? null : await prepareLogo(file);
      await saveCenterSettings({ logo });
      toast.success(remove ? s.logoRemoved : s.logoSaved);
      center.refresh(); reload();
    } catch (er) { toast.error(er?.message === 'bad_file' ? s.logoBad : er?.message === 'too_big' ? s.logoBig : t.msg.genericError); } finally { setLogoBusy(false); }
  };

  const save = async (e) => {
    e.preventDefault();
    if (f.name.trim().length < 2) return;
    setBusy(true);
    try {
      await saveCenterSettings({ name: f.name.trim(), city: f.city.trim(), phone: f.phone.trim() || null, email: f.email.trim() || null, address: f.address.trim() || null });
      toast.success(s.saved);
      center.refresh();
      reload();
    } catch { toast.error(t.msg.genericError); } finally { setBusy(false); }
  };

  if (error && !data) return <div className="flex items-center gap-3 text-sm text-slate-600"><AlertTriangle size={18} className="text-amber-600" />{s.setup}<button onClick={reload} className="ms-auto inline-flex items-center gap-1 text-brand"><RefreshCw size={14} />{t.msg.retry}</button></div>;
  if (loading && !f) return <div className="space-y-3"><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" /></div>;
  if (!f) return null;
  return (
    <form onSubmit={save} className="space-y-4">
      <div className="flex flex-wrap items-center gap-4 rounded-xl border border-line bg-canvas p-4">
        <CenterLogo size="h-16 w-16" icon={28} rounded="rounded-xl" />
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold">{s.logo}</div>
          <p className="mt-0.5 text-xs text-slate-500">{s.logoHelp}</p>
        </div>
        {admin && (
          <div className="flex items-center gap-2">
            <label className={'inline-flex cursor-pointer items-center gap-2 rounded-lg border border-line bg-white px-3 py-2 text-sm font-medium transition-colors hover:bg-slate-50 ' + (logoBusy ? 'pointer-events-none opacity-60' : '')}>
              {logoBusy ? <Loader size={15} className="animate-spin" /> : <ImagePlus size={15} />}{center.logo ? s.logoChange : s.logoUpload}
              <input type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="sr-only" onChange={(e) => { const f0 = e.target.files?.[0]; e.target.value = ''; if (f0) changeLogo(f0); }} />
            </label>
            {center.logo && <button type="button" onClick={() => changeLogo(null, true)} disabled={logoBusy} className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600" title={s.logoRemove} aria-label={s.logoRemove}><Trash2 size={15} /></button>}
          </div>
        )}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block"><span className="mb-1 block text-xs font-medium text-slate-500">{s.name}</span><input value={f.name} onChange={(e) => set('name', e.target.value)} disabled={!admin} className={inputCls} /></label>
        <label className="block"><span className="mb-1 block text-xs font-medium text-slate-500">{s.city}</span><input value={f.city} onChange={(e) => set('city', e.target.value)} disabled={!admin} className={inputCls} /></label>
        <label className="block"><span className="mb-1 block text-xs font-medium text-slate-500">{s.phone}</span><input type="tel" dir="ltr" value={f.phone} onChange={(e) => set('phone', e.target.value)} disabled={!admin} className={inputCls + ' text-start'} /></label>
        <label className="block"><span className="mb-1 block text-xs font-medium text-slate-500">{s.email}</span><input type="email" dir="ltr" value={f.email} onChange={(e) => set('email', e.target.value)} disabled={!admin} className={inputCls + ' text-start'} /></label>
      </div>
      <label className="block"><span className="mb-1 block text-xs font-medium text-slate-500">{s.address}</span><input value={f.address} onChange={(e) => set('address', e.target.value)} disabled={!admin} className={inputCls} /></label>
      {admin ? (
        <button type="submit" disabled={busy || f.name.trim().length < 2} className="inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white shadow-sm shadow-brand/30 transition-all hover:bg-indigo-600 disabled:opacity-60">{busy ? <Loader size={15} className="animate-spin" /> : <Check size={15} />}{s.save}</button>
      ) : <p className="text-sm text-slate-500">{s.adminOnly}</p>}
    </form>
  );
}

function Team() {
  const { t } = useLang();
  const toast = useToast();
  const { user } = useAuth();
  const s = t.set;
  const { data, loading, error, reload } = useLive(listStaff, NO_TABLES);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('staff');
  const [teacherId, setTeacherId] = useState('');
  const [teachers, setTeachers] = useState([]);
  useEffect(() => { fetchTeachers().then(setTeachers).catch(() => setTeachers([])); }, []);
  const [busy, setBusy] = useState(false);

  const fail = (e) => { const k = errKind(e); toast.error(k === 'notFound' ? s.notFound : k === 'self' ? s.cannotSelf : t.msg.genericError); };
  const add = async (e) => {
    e.preventDefault();
    if (!email.trim()) return;
    if (role === 'teacher' && !teacherId) { toast.error(s.pickTeacher); return; }
    setBusy(true);
    try { await addStaff(email.trim(), role, teacherId); toast.success(s.added); setEmail(''); reload(); } catch (er) { fail(er); } finally { setBusy(false); }
  };
  const remove = async (m) => { try { await removeStaff(m.user_id); toast.success(s.removed); reload(); } catch (er) { fail(er); } };

  return (
    <div className="space-y-6">
      {error && !data ? <div className="flex items-center gap-3 text-sm text-slate-600"><AlertTriangle size={18} className="text-amber-600" />{s.setup}</div>
        : loading && !data ? <Skeleton className="h-24 w-full" />
        : (
          <div className="overflow-x-auto rounded-xl border border-line">
            <table className="w-full min-w-[480px] text-sm">
              <thead><tr className="bg-canvas text-xs font-medium uppercase tracking-wide text-slate-500">{[s.colEmail, s.colRole, ''].map((h, i) => <th key={i} className="px-4 py-2.5 text-start font-medium">{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-line">
                {(data || []).map((m) => (
                  <tr key={m.user_id}>
                    <td className="px-4 py-2.5" dir="ltr"><span className="font-medium">{m.email}</span>{(m.user_id === user?.id || m.email === user?.email) && <span className="ms-2 rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-brand">{s.you}</span>}</td>
                    <td className="px-4 py-2.5"><span className={'rounded-full px-2.5 py-1 text-xs font-medium ' + (m.role === 'admin' ? 'bg-violet-50 text-violet-700' : m.role === 'teacher' ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-700')}>{m.role === 'admin' ? s.roleAdmin : m.role === 'teacher' ? s.roleTeacher + (m.teacher_name ? ' · ' + m.teacher_name : '') : s.roleStaff}</span></td>
                    <td className="px-4 py-2.5 text-end">{m.user_id !== user?.id && m.email !== user?.email && <button onClick={() => remove(m)} title={s.removeBtn} aria-label={s.removeBtn} className="rounded-lg p-2 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600"><Trash2 size={15} /></button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      <form onSubmit={add} className="rounded-xl border border-dashed border-line bg-canvas p-4">
        <h3 className="text-sm font-semibold">{s.addTitle}</h3>
        <p className="mt-1 text-xs text-slate-500">{s.addHelp}</p>
        <div className="mt-3 flex flex-wrap items-end gap-3">
          <label className="min-w-[14rem] flex-[2]"><span className="mb-1 block text-xs font-medium text-slate-500">{s.email}</span><input type="email" dir="ltr" value={email} onChange={(e) => setEmail(e.target.value)} className={inputCls + ' text-start'} /></label>
          <Select className="w-36" label={s.colRole} value={role} onChange={setRole}><option value="staff">{s.roleStaff}</option><option value="admin">{s.roleAdmin}</option><option value="teacher">{s.roleTeacher}</option></Select>
          {role === 'teacher' && <Select className="w-48" label={s.teacherRecord} value={teacherId} onChange={setTeacherId}><option value="">{s.pickTeacher}</option>{teachers.map((tc) => <option key={tc.uid} value={tc.uid}>{tc.name}</option>)}</Select>}
          <button type="submit" disabled={busy || !email.trim()} className="inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white shadow-sm shadow-brand/30 transition-all hover:bg-indigo-600 disabled:opacity-60">{busy ? <Loader size={15} className="animate-spin" /> : <UserPlus size={15} />}{s.addBtn}</button>
        </div>
      </form>
    </div>
  );
}

function Account() {
  const { t } = useLang();
  const toast = useToast();
  const { user, signOut } = useAuth();
  const s = t.set;
  const [pw, setPw] = useState('');
  const [busy, setBusy] = useState(false);
  const submit = async (e) => {
    e.preventDefault();
    if (pw.length < 8) return toast.error(s.pwShort);
    setBusy(true);
    try { await changePassword(pw); toast.success(s.pwChanged); setPw(''); } catch { toast.error(t.msg.genericError); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-slate-600">{s.signedInAs} <b className="text-ink" dir="ltr">{user?.email}</b></p>
        <button onClick={signOut} className="inline-flex items-center gap-2 rounded-lg border border-line bg-white px-3.5 py-2 text-sm font-medium transition-colors hover:bg-slate-50 hover:text-rose-600"><LogOut size={15} className="rtl:-scale-x-100" />{t.auth.signOut}</button>
      </div>
      <form onSubmit={submit} className="flex flex-wrap items-end gap-3 border-t border-line pt-5">
        <label className="min-w-[14rem] flex-1"><span className="mb-1 block text-xs font-medium text-slate-500">{s.newPw}</span><input type="password" autoComplete="new-password" dir="ltr" value={pw} onChange={(e) => setPw(e.target.value)} className={inputCls + ' text-start'} /><span className="mt-1 block text-xs text-slate-400">{s.pwHint}</span></label>
        <button type="submit" disabled={busy || !pw} className="mb-5 inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white shadow-sm shadow-brand/30 transition-all hover:bg-indigo-600 disabled:opacity-60">{busy ? <Loader size={15} className="animate-spin" /> : <KeyRound size={15} />}{s.changePw}</button>
      </form>
    </div>
  );
}

export default function Settings() {
  const { t, lang, setLang } = useLang();
  const { role } = useAuth();
  const s = t.set;
  const admin = role === 'admin';
  return (
    <>
      <div><h1 className="text-2xl font-semibold tracking-tight">{s.title}</h1><p className="mt-1 text-sm text-slate-500">{s.sub}</p></div>
      <div className="mx-auto w-full max-w-3xl space-y-6">
        <Section Icon={Building2} title={s.profile} sub={s.profileSub}><Profile admin={admin} /></Section>
        {admin && <Section Icon={ShieldCheck} title={s.team} sub={s.teamSub}><Team /></Section>}
        <Section Icon={KeyRound} title={s.account}><Account /></Section>
        <Section Icon={Languages} title={s.prefs} sub={s.prefsSub}><LangSwitch lang={lang} setLang={setLang} /></Section>
      </div>
    </>
  );
}
