import { useCallback, useEffect, useMemo, useState } from 'react';
import { Sparkles, Pencil, Eye, Send, RotateCcw, Loader, AlertTriangle, RefreshCw, CalendarClock, MessageCircle, BookOpen, FileEdit, CheckCircle2, Send as SendIcon, Info } from 'lucide-react';
import { Card, Skeleton } from './ui';
import ExerciseModal from './ExerciseModal';
import { oneSub } from '../lib/tasks';
import { useLive } from '../lib/useLive';
import { exercisesPageData, exercisesStatus, generateExercise, insertExercise, sendExercise } from '../lib/db';
import { trackOf, trackLabel } from '../timetableData';
import { weekStartFor } from '../lib/weeks';
import { useToast } from '../lib/toast';
import { useLang } from '../lib/lang';

const TABLES = ['exercises', 'exercise_deliveries', 'exercise_submissions', 'students', 'timetable_sessions'];
const STATUS_STYLE = { none: 'bg-slate-100 text-slate-600', draft: 'bg-amber-50 text-amber-700', approved: 'bg-indigo-50 text-brand', sent: 'bg-emerald-50 text-emerald-700' };

export default function Exercises() {
  const { t } = useLang();
  const toast = useToast();
  const x = t.ex;
  const [offset, setOffset] = useState(0);
  const weekStart = useMemo(() => weekStartFor(offset), [offset]);
  const loader = useCallback(() => exercisesPageData(weekStart), [weekStart]);
  const { data, loading, error, reload } = useLive(loader, TABLES);
  const [status, setStatus] = useState(null);
  const [busyKey, setBusyKey] = useState(null);
  const [bulk, setBulk] = useState(false);
  const [progress, setProgress] = useState('');
  const [statusErr, setStatusErr] = useState(null);
  const [topics, setTopics] = useState({});
  const [openId, setOpenId] = useState(null);
  const [confirming, setConfirming] = useState(null);
  const [sending, setSending] = useState(false);

  useEffect(() => { exercisesStatus().then(setStatus).catch((e) => { setStatus(null); setStatusErr(e); }); }, []);

  const apiError = (e) => {
    const m = String(e?.message || '');
    const st = e?.status;
    if (e?.reason === 'gemini_key_invalid') return x.errGeminiKey;
    if (e?.reason === 'gemini_quota') return x.errQuota;
    if (e?.reason === 'gemini_unavailable' || e?.reason === 'gemini_timeout') return x.errUnavailable;
    if (m.includes('whatsapp_not_configured')) return x.errWhatsapp;
    if (m.includes('gemini_not_configured')) return x.errNoGemini;
    if (m.includes('server_not_configured')) return x.errNoServiceKey;
    if (m.includes('server_key_invalid')) return x.errKeyInvalid;
    if (m.includes('migration_missing')) return x.errMigration;
    if (m.includes('database_error')) return x.errDatabase + (e?.detail ? ' [' + e.detail + ']' : '');
    if (m.includes('generation_failed')) return x.errGemini + (e?.detail ? ' [' + e.detail + ']' : '');
    if (m.includes('exists')) return x.errExists;
    if (st === 404 && m === 'api_error') return x.errNoApi;
    if (st === 403) return x.errNotStaff;
    if (st === 401) return x.errSession;
    return t.msg.genericError;
  };
  const isConfigError = (e) => ['server_key_invalid', 'server_not_configured', 'migration_missing', 'gemini_not_configured', 'database_error'].some((c) => String(e?.message || '').includes(c)) || ['gemini_key_invalid', 'gemini_quota'].includes(e?.reason) || [401, 403].includes(e?.status) || (e?.status === 404 && e?.message === 'api_error');

  const courses = useMemo(() => {
    if (!data) return [];
    const map = new Map();
    data.sessions.forEach((s) => {
      const k = [s.track, s.level || '', s.title].join('|');
      if (!map.has(k)) map.set(k, { key: k, title: s.title, track: s.track, level: s.level || null, sessionIds: [], students: [] });
      map.get(k).sessionIds.push(s.id);
    });
    data.students.forEach((st) => { for (const c of map.values()) if (c.sessionIds.includes(st.session_id)) { c.students.push(st); break; } });
    return [...map.values()].filter((c) => c.students.length).sort((a, b) => a.title.localeCompare(b.title)).map((c) => {
      const exercise = data.exercises.find((e) => e.course_title === c.title && e.track === c.track && (e.level || null) === c.level) || null;
      const dl = exercise ? data.deliveries.filter((d) => d.exercise_id === exercise.id) : [];
      const subs = dl.map((d) => oneSub(d.exercise_submissions)).filter(Boolean);
      return { ...c, exercise, submitted: subs.length, toGrade: subs.filter((s) => !s.graded_at).length, sent: dl.filter((d) => d.status === 'sent').length, failedN: dl.filter((d) => d.status === 'failed').length, opened: dl.filter((d) => d.opened_at).length };
    });
  }, [data]);

  const kpi = {
    courses: courses.length,
    review: courses.filter((c) => c.exercise?.status === 'draft').length,
    approved: courses.filter((c) => c.exercise?.status === 'approved').length,
    sent: courses.filter((c) => c.exercise?.status === 'sent').length
  };
  const missing = courses.filter((c) => !c.exercise);
  const dfmt = new Intl.DateTimeFormat(t.locale, { day: 'numeric', month: 'long' });
  const weekLabel = x.weekOf + ' ' + dfmt.format(new Date(weekStart + 'T00:00:00'));
  const lookup = courses.find((c) => c.exercise?.id === openId) || null;

  const generate = async (c) => {
    setBusyKey(c.key);
    try { await generateExercise({ courseTitle: c.title, track: c.track, level: c.level }, weekStart, false, topics[c.key] || ''); toast.success(x.generatedToast); reload(); }
    catch (e) { toast.error(apiError(e)); } finally { setBusyKey(null); }
  };
  const generateAll = async () => {
    setBulk(true);
    let done = 0, failed = 0, firstErr = null;
    for (const c of missing) {
      setProgress(done + failed + 1 + '/' + missing.length);
      try { await generateExercise({ courseTitle: c.title, track: c.track, level: c.level }, weekStart); done++; }
      catch (e) { failed++; if (!firstErr) firstErr = e; if (isConfigError(e)) break; }
    }
    setBulk(false); setProgress('');
    if (done) toast.success(done + ' ' + x.draftsCreated);
    if (firstErr) toast.error(apiError(firstErr));
    reload();
  };
  const writeMyself = async (c) => {
    setBusyKey(c.key);
    try { const row = await insertExercise({ week_start: weekStart, course_title: c.title, track: c.track, level: c.level, title: c.title, body: '', status: 'draft', generated_by: 'teacher' }); await reload(); setOpenId(row.id); }
    catch { toast.error(t.msg.genericError); } finally { setBusyKey(null); }
  };
  const doSend = async () => {
    setSending(true);
    try {
      const r = await sendExercise(confirming.exercise.id);
      toast.success(x.sentToast + ' ' + r.sent + ' ' + x.delivered + (r.failed ? ', ' + r.failed + ' ' + x.failed : ''));
      setConfirming(null); reload();
    } catch (e) { toast.error(apiError(e)); setConfirming(null); } finally { setSending(false); }
  };

  const badge = (c) => {
    const k = c.exercise ? c.exercise.status : 'none';
    return <span className={'rounded-full px-2.5 py-1 text-xs font-semibold ' + STATUS_STYLE[k]}>{k === 'none' ? x.stNone : x['st' + k[0].toUpperCase() + k.slice(1)]}</span>;
  };
  const kpis = [[BookOpen, x.kCourses, kpi.courses], [FileEdit, x.kReview, kpi.review], [CheckCircle2, x.kApproved, kpi.approved], [SendIcon, x.kSent, kpi.sent]];
  const smallBtn = 'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60';

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-2xl font-semibold tracking-tight">{x.title}</h1><p className="mt-1 max-w-2xl text-sm text-slate-500">{x.sub}</p></div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-line bg-white p-0.5">
            {[[0, x.thisWeek], [1, x.nextWeek]].map(([o, label]) => <button key={o} onClick={() => setOffset(o)} className={'rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ' + (offset === o ? 'bg-brand text-white shadow-sm' : 'text-slate-500 hover:text-ink')}>{label}</button>)}
          </div>
          <button onClick={generateAll} disabled={bulk || !missing.length} className="inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white shadow-sm shadow-brand/30 transition-all hover:-translate-y-px hover:bg-indigo-600 hover:shadow-md disabled:translate-y-0 disabled:opacity-50 disabled:shadow-none">
            {bulk ? <Loader size={16} className="animate-spin" /> : <Sparkles size={16} />}{bulk ? x.generating + ' ' + progress : x.generateAll}
          </button>
        </div>
      </div>

      <div className="flex items-start gap-3 rounded-xl border border-indigo-100 bg-indigo-50/60 px-4 py-3 text-sm text-slate-700"><CalendarClock size={18} className="mt-0.5 shrink-0 text-brand" /><div><b>{x.autoTitle}.</b> {x.autoBody} <span className="text-slate-500">· {weekLabel}</span></div></div>
      {statusErr && <div className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"><AlertTriangle size={18} className="mt-0.5 shrink-0" />{apiError(statusErr)}</div>}
      {status && !status.whatsapp && <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800"><Info size={18} className="mt-0.5 shrink-0" />{x.waMissing}</div>}
      {status && !status.gemini && <div className="flex items-start gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800"><Info size={18} className="mt-0.5 shrink-0" />{x.geminiMissing}</div>}

      <section className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        {kpis.map(([Icon, label, v], i) => (
          <Card key={i} className="p-4"><div className="flex items-center justify-between"><span className="text-sm font-medium text-slate-500">{label}</span><span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-50 text-brand"><Icon size={16} /></span></div>
            {loading && !data ? <Skeleton className="mt-3 h-7 w-12" /> : <div className="mt-2 text-2xl font-semibold">{v}</div>}</Card>
        ))}
      </section>

      {loading && !data ? (
        <div className="grid gap-4 lg:grid-cols-2">{[0, 1, 2, 3].map((i) => <Card key={i} className="space-y-3 p-5"><Skeleton className="h-5 w-40" /><Skeleton className="h-4 w-56" /><Skeleton className="h-9 w-36" /></Card>)}</div>
      ) : error && !data ? (
        <Card className="mx-auto max-w-md p-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-rose-50 text-rose-600"><AlertTriangle size={22} /></div>
          <p className="mt-4 font-medium">{t.msg.loadError}</p><p className="mt-1 text-sm text-slate-500">{x.setupMissing}</p>
          <button onClick={reload} className="mt-4 inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-indigo-600"><RefreshCw size={15} />{t.msg.retry}</button>
        </Card>
      ) : courses.length === 0 ? (
        <Card className="p-10 text-center text-sm text-slate-500">{x.noCourses}</Card>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {courses.map((c) => {
            const tr = trackOf(c.track);
            const ex = c.exercise;
            return (
              <Card key={c.key} className="flex flex-col p-5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3"><span className={'mt-0.5 h-10 w-1.5 shrink-0 rounded-full ' + tr.bar}></span>
                    <div><h2 className="font-semibold">{c.title}</h2><p className="text-xs text-slate-500">{trackLabel(t, c.track)}{c.level ? ' · ' + c.level : ''} · {c.students.length} {x.students}</p></div></div>
                  {badge(c)}
                </div>
                {ex && <p className="mt-3 line-clamp-1 text-sm text-slate-600" dir="ltr">{ex.title}</p>}
                {ex && ex.status !== 'draft' && c.submitted > 0 && (
                  <button onClick={() => setOpenId(ex.id)} className="mt-2 flex flex-wrap items-center gap-x-3 text-start text-xs font-medium"><span className="text-brand">{c.submitted}/{c.students.length} {x.cardSubmitted}</span>{c.toGrade > 0 && <span className="rounded-full bg-amber-50 px-2 py-0.5 font-semibold text-amber-700">{c.toGrade} {x.cardToGrade}</span>}</button>
                )}
                {ex?.status === 'sent' && (
                  <p className="mt-2 flex flex-wrap gap-x-3 text-xs font-medium"><span className="text-emerald-700">{c.sent}/{c.students.length} {x.delivered}</span><span className="text-slate-500">{c.opened} {x.opened}</span>{c.failedN > 0 && <span className="text-rose-600">{c.failedN} {x.failed}</span>}</p>
                )}
                <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-4">
                  {!ex && <>
                    <input value={topics[c.key] || ''} maxLength={300} onChange={(e) => setTopics((m) => ({ ...m, [c.key]: e.target.value }))} placeholder={x.topicPh} aria-label={x.topicLabel} className="mb-1 w-full rounded-lg border border-line bg-canvas px-3 py-2 text-sm outline-none transition-all placeholder:text-slate-400 focus:border-brand focus:bg-white focus:ring-4 focus:ring-brand/10" />
                    <button onClick={() => generate(c)} disabled={busyKey === c.key} className={smallBtn + ' bg-brand text-white hover:bg-indigo-600'}>{busyKey === c.key ? <Loader size={13} className="animate-spin" /> : <Sparkles size={13} />}{x.generate}</button>
                    <button onClick={() => writeMyself(c)} disabled={busyKey === c.key} className={smallBtn + ' border border-line bg-white hover:bg-slate-50'}><Pencil size={13} />{x.write}</button>
                  </>}
                  {ex?.status === 'draft' && <button onClick={() => setOpenId(ex.id)} className={smallBtn + ' bg-amber-500 text-white hover:bg-amber-600'}><Eye size={13} />{x.review}</button>}
                  {ex?.status === 'approved' && <>
                    <button onClick={() => setOpenId(ex.id)} className={smallBtn + ' border border-line bg-white hover:bg-slate-50'}><Eye size={13} />{x.review}</button>
                    <button onClick={() => setConfirming(c)} className={smallBtn + ' bg-emerald-600 text-white hover:bg-emerald-700'}><Send size={13} />{x.sendNow}</button>
                  </>}
                  {ex?.status === 'sent' && <>
                    <button onClick={() => setOpenId(ex.id)} className={smallBtn + ' border border-line bg-white hover:bg-slate-50'}><Eye size={13} />{x.view}</button>
                    {c.failedN > 0 && <button onClick={() => setConfirming(c)} className={smallBtn + ' bg-rose-600 text-white hover:bg-rose-700'}><RotateCcw size={13} />{x.retry}</button>}
                    <button onClick={() => setOpenId(ex.id)} className={smallBtn + ' text-emerald-700 hover:bg-emerald-50'}><MessageCircle size={13} />{x.manual}</button>
                  </>}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {lookup && <ExerciseModal exercise={lookup.exercise} course={lookup} weekStart={weekStart} apiError={apiError} onClose={() => setOpenId(null)} onChanged={reload} onSend={() => setConfirming(lookup)} />}
      {confirming && (
        <div className="fixed inset-0 z-[55] flex items-end justify-center bg-ink/40 p-4 backdrop-blur-sm sm:items-center" onClick={() => setConfirming(null)}>
          <div className="pop w-full max-w-sm rounded-2xl border border-line bg-white p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex h-11 w-11 items-center justify-center rounded-full bg-emerald-50 text-emerald-600"><MessageCircle size={20} /></div>
            <h3 className="mt-4 text-lg font-semibold">{confirming.title}</h3>
            <p className="mt-2 text-sm text-slate-600">{x.confirmSend.replace('{n}', confirming.students.length)}</p>
            <div className="mt-6 flex gap-2">
              <button onClick={() => setConfirming(null)} className="flex-1 rounded-lg border border-line bg-white px-4 py-2 text-sm font-medium transition-colors hover:bg-slate-50">{t.st.cancel}</button>
              <button onClick={doSend} disabled={sending} className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-70">{sending ? <Loader size={15} className="animate-spin" /> : <Send size={15} />}{x.sendNow}</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
