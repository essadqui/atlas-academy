import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Check, Loader, BookOpen, AlertTriangle, Trash2, Sparkles, ArrowRight } from 'lucide-react';
import { Card, Skeleton, Select } from './ui';
import { useLive } from '../lib/useLive';
import { fetchSessions, listLessons, saveLesson, deleteLesson } from '../lib/db';
import { classDates } from '../lib/classDates';
import { trackLabel, dayName, fmtTime } from '../timetableData';
import { useToast } from '../lib/toast';
import { useLang } from '../lib/lang';

const TABLES = ['timetable_sessions', 'lesson_logs'];
const field = 'w-full rounded-lg border border-line bg-white px-3 py-2 text-sm outline-none transition-all placeholder:text-slate-400 hover:border-slate-300 focus:border-brand focus:ring-4 focus:ring-brand/10';

export default function Lessons({ go }) {
  const { t } = useLang();
  const a = t.les;
  const toast = useToast();
  const { data: sessions, loading, error, reload } = useLive(fetchSessions, TABLES);
  const [sid, setSid] = useState('');
  const [date, setDate] = useState('');
  const [entries, setEntries] = useState(null);
  const [f, setF] = useState({ topic: '', content: '', homework: '' });
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);

  const list = useMemo(() => sessions || [], [sessions]);
  const ses = list.find((s) => s.id === sid) || null;
  const byDate = useMemo(() => Object.fromEntries((entries || []).map((e) => [e.lesson_date, e])), [entries]);
  const dates = useMemo(() => (ses ? [...new Set([...classDates(ses.day), ...(entries || []).map((e) => e.lesson_date)])].sort().reverse() : []), [ses, entries]);

  useEffect(() => { if (!sid && list.length) setSid(list[0].id); }, [list, sid]);
  const refresh = useCallback(() => (sid ? listLessons(sid).then(setEntries).catch(() => setEntries([])) : Promise.resolve()), [sid]);
  useEffect(() => { setEntries(null); refresh(); }, [refresh]);
  useEffect(() => { if (ses && !dates.includes(date)) setDate(dates[0] || ''); }, [ses, entries, dates, date]);
  const fill = useCallback((d) => { const e = byDate[d]; setF({ topic: e?.topic || '', content: e?.content || '', homework: e?.homework || '' }); setDirty(false); setConfirmDel(false); }, [byDate]);
  const dirtyRef = useRef(false);
  useEffect(() => { dirtyRef.current = dirty; }, [dirty]);
  const prevDate = useRef('');
  useEffect(() => { if (!(prevDate.current === '' && dirtyRef.current)) fill(date); prevDate.current = date; }, [date]);                              // switching class date discards unsaved typing
  useEffect(() => { if (!dirtyRef.current) fill(date); }, [entries]);    // late-arriving data never wipes what the user is typing

  const set = (k) => (e) => { setDirty(true); setF((x) => ({ ...x, [k]: e.target.value })); };
  const save = async () => {
    if (!f.topic.trim()) { toast.error(a.topicRequired); return; }
    setBusy(true);
    try { await saveLesson(sid, date, { topic: f.topic.trim(), content: f.content.trim(), homework: f.homework.trim() }); toast.success(a.saved); setDirty(false); await refresh(); }
    catch (e) { const m = String(e?.message || ''); toast.error(m.includes('wrong_weekday') ? a.errWeekday : m.includes('future_date') ? a.errFuture : /row-level|forbidden/.test(m) ? a.errForbidden : t.msg.genericError); }
    finally { setBusy(false); }
  };
  const remove = async () => {
    if (!confirmDel) { setConfirmDel(true); return; }
    setBusy(true);
    try { await deleteLesson(byDate[date].id); toast.success(a.deleted); await refresh(); } catch { toast.error(t.msg.genericError); } finally { setBusy(false); setConfirmDel(false); }
  };
  const label = (d) => new Intl.DateTimeFormat(t.locale, { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(d + 'T12:00:00')) + (byDate[d] ? '  ✓' : '');

  return (
    <>
      <div><h1 className="text-2xl font-semibold tracking-tight">{a.title}</h1><p className="mt-1 max-w-2xl text-sm text-slate-500">{a.sub}</p></div>
      {error && !sessions ? (
        <Card className="p-6"><div className="flex items-center gap-3 text-sm text-slate-600"><AlertTriangle size={18} className="text-amber-600" />{t.msg.genericError}<button onClick={reload} className="ms-auto text-brand">{t.msg.retry}</button></div></Card>
      ) : loading && !sessions ? <Skeleton className="h-40 w-full" /> : !list.length ? (
        <Card className="p-8 text-center text-sm text-slate-500">{a.noClasses}</Card>
      ) : (
        <div className="grid gap-5 lg:grid-cols-[1fr_20rem]">
          <div className="space-y-5">
            <Card className="p-4 sm:p-5">
              <div className="grid gap-3 sm:grid-cols-2">
                <Select label={a.class} value={sid} onChange={(v) => { setSid(v); setDate(''); }}>
                  {list.map((s) => <option key={s.id} value={s.id}>{s.title} — {dayName(t.locale, s.day, 'short')} {fmtTime(s.start)}</option>)}
                </Select>
                <Select label={a.date} value={date} onChange={setDate}>{dates.map((d) => <option key={d} value={d}>{label(d)}</option>)}</Select>
              </div>
              {ses && <p className="mt-3 text-xs text-slate-500">{trackLabel(t, ses.track)}{ses.level ? ' · ' + ses.level : ''} · {ses.teacher}</p>}
            </Card>
            <Card className="p-4 sm:p-5">
              <div className="space-y-4">
                <label className="block"><span className="mb-1 block text-xs font-medium text-slate-500">{a.topic} *</span>
                  <input value={f.topic} onChange={set('topic')} maxLength={200} placeholder={a.topicPh} className={field} /></label>
                <label className="block"><span className="mb-1 block text-xs font-medium text-slate-500">{a.content}</span>
                  <textarea value={f.content} onChange={set('content')} maxLength={2000} rows={5} placeholder={a.contentPh} className={field + ' resize-y leading-6'}></textarea></label>
                <label className="block"><span className="mb-1 block text-xs font-medium text-slate-500">{a.homework}</span>
                  <input value={f.homework} onChange={set('homework')} maxLength={500} placeholder={a.homeworkPh} className={field} /></label>
              </div>
              <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs text-slate-500">{dirty ? a.unsaved : byDate[date] ? a.logged : a.notLogged}</span>
                <div className="flex items-center gap-2">
                  {byDate[date] && <button onClick={remove} disabled={busy} className={'inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-sm font-medium transition-colors ' + (confirmDel ? 'border-rose-600 bg-rose-600 text-white' : 'border-line bg-white text-slate-600 hover:bg-rose-50 hover:text-rose-600')}><Trash2 size={14} />{confirmDel ? a.confirmDelete : a.delete}</button>}
                  <button onClick={save} disabled={busy || !dirty || !date} className="inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white shadow-sm shadow-brand/30 transition-colors hover:bg-indigo-600 disabled:opacity-50">{busy ? <Loader size={15} className="animate-spin" /> : <Check size={15} />}{a.save}</button>
                </div>
              </div>
            </Card>
          </div>
          <div className="space-y-5">
            <Card className="overflow-hidden">
              <div className="border-b border-line px-4 py-3 text-sm font-semibold">{a.recent}</div>
              {entries === null ? <div className="p-4"><Skeleton className="h-10 w-full" /></div> : !entries.length ? (
                <p className="flex items-center gap-2 px-4 py-6 text-sm text-slate-500"><BookOpen size={16} />{a.none}</p>
              ) : (
                <ul className="max-h-96 divide-y divide-line overflow-y-auto">
                  {entries.map((e) => (
                    <li key={e.id}><button onClick={() => setDate(e.lesson_date)} className={'w-full px-4 py-3 text-start transition-colors hover:bg-slate-50 ' + (e.lesson_date === date ? 'bg-indigo-50/60' : '')}>
                      <span className="block text-xs text-slate-500">{label(e.lesson_date).replace('  ✓', '')}</span><span className="block truncate text-sm font-medium">{e.topic}</span>
                    </button></li>
                  ))}
                </ul>
              )}
            </Card>
            <Card className="p-4 text-sm">
              <div className="flex items-start gap-3"><span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-brand"><Sparkles size={16} /></span>
                <div><p className="font-medium">{a.aiTitle}</p><p className="mt-1 text-xs leading-5 text-slate-500">{a.aiHelp}</p>
                  <button onClick={() => go('/exercises')} className="mt-3 inline-flex items-center gap-1.5 text-xs font-semibold text-brand hover:underline">{a.openExercises}<ArrowRight size={13} className="rtl:rotate-180" /></button></div></div>
            </Card>
          </div>
        </div>
      )}
    </>
  );
}
