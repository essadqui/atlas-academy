import { useState } from 'react';
import { X, Check, Loader, Send, RotateCcw, Sparkles, Trash2, MessageCircle, Eye, Pencil, Inbox } from 'lucide-react';
import ExerciseView from './ExerciseView';
import ExerciseSubmissions from './ExerciseSubmissions';
import { updateExercise, deleteExercise, ensureDeliveries, markDeliverySent, generateExercise } from '../lib/db';
import { toWhatsAppNumber } from '../lib/phone';
import { useToast } from '../lib/toast';
import { useLang } from '../lib/lang';
import { useAuth } from '../lib/auth';

const field = 'w-full rounded-lg border border-line bg-white px-3 py-2 text-sm outline-none transition-all placeholder:text-slate-400 hover:border-slate-300 focus:border-brand focus:ring-4 focus:ring-brand/10 disabled:bg-slate-50 disabled:text-slate-500';

export default function ExerciseModal({ exercise, course, weekStart, onClose, onChanged, onSend, apiError }) {
  const { t } = useLang();
  const toast = useToast();
  const { user } = useAuth();
  const x = t.ex;
  const [title, setTitle] = useState(exercise.title);
  const [body, setBody] = useState(exercise.body);
  const [key, setKey] = useState(exercise.answer_key);
  const [tab, setTab] = useState('edit');
  const [busy, setBusy] = useState('');
  const [topic, setTopic] = useState('');
  const [showSubs, setShowSubs] = useState(false);
  const [manual, setManual] = useState(null);       // null = closed, [] = loading, rows = deliveries
  const locked = exercise.status === 'sent';
  const draft = exercise.status === 'draft';
  const fields = () => ({ title: title.trim() || exercise.title, body, answer_key: key });

  const run = async (name, fn) => {
    setBusy(name);
    try { await fn(); } catch (e) { toast.error(apiError(e)); } finally { setBusy(''); }
  };
  const save = () => run('save', async () => { await updateExercise(exercise.id, fields()); toast.success(x.saved); onChanged(); });
  const approve = () => run('approve', async () => {
    if (body.trim().length < 20) { toast.error(x.needBody); return; }
    await updateExercise(exercise.id, { ...fields(), status: 'approved', approved_by: user?.id || null, approved_at: new Date().toISOString() });
    toast.success(x.approvedToast); onChanged();
  });
  const unapprove = () => run('unapprove', async () => { await updateExercise(exercise.id, { status: 'draft', approved_by: null, approved_at: null }); toast.success(x.unapprovedToast); onChanged(); });
  const regenerate = () => run('regen', async () => {
    const { exercise: e } = await generateExercise({ courseTitle: course.title, track: course.track, level: course.level }, weekStart, true, topic);
    setTitle(e.title); setBody(e.body); setKey(e.answer_key); toast.success(x.generatedToast); onChanged();
  });
  const remove = () => run('delete', async () => { await deleteExercise(exercise.id); toast.success(x.deleted); onClose(); onChanged(); });

  const openManual = () => run('manual', async () => { setManual([]); setManual(await ensureDeliveries(exercise.id, course.students.map((s) => s.id))); });
  const sendOne = async (stu, d) => {
    const num = toWhatsAppNumber(stu.phone);
    if (!num) return;
    const link = window.location.origin + '/e/' + d.token;
    const text = x.waMessage.replace('{name}', stu.full_name.split(' ')[0]).replace('{course}', course.title).replace('{link}', link);
    window.open('https://wa.me/' + num + '?text=' + encodeURIComponent(text), '_blank', 'noopener');   // must happen synchronously in the click
    try { await markDeliverySent(d.id); setManual((r) => r.map((y) => (y.id === d.id ? { ...y, status: 'sent' } : y))); onChanged(); } catch (e) { toast.error(apiError(e)); }
  };

  const spinner = (n, Icon) => (busy === n ? <Loader size={15} className="animate-spin" /> : <Icon size={15} />);
  const btn = 'inline-flex items-center justify-center gap-2 rounded-lg px-3.5 py-2 text-sm font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-60';

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-0 backdrop-blur-sm sm:items-center sm:p-4" onClick={onClose}>
      <div className="pop flex max-h-[94vh] w-full max-w-2xl flex-col rounded-t-2xl border border-line bg-white shadow-2xl sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-4 border-b border-line px-6 py-4">
          <div><p className="text-xs font-medium text-slate-500">{course.title} · {course.track}{course.level ? ' · ' + course.level : ''}</p><h3 className="text-lg font-semibold">{x['st' + exercise.status[0].toUpperCase() + exercise.status.slice(1)]}</h3></div>
          <button onClick={onClose} className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100" aria-label={t.close}><X size={18} /></button>
        </div>

        <div className="overflow-y-auto px-6 py-5">
          <div className="mb-4 inline-flex rounded-lg border border-line bg-white p-0.5">
            {[['edit', Pencil, x.tabEdit], ['preview', Eye, x.tabPreview]].map(([k, Icon, label]) => (
              <button key={k} onClick={() => setTab(k)} className={'inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ' + (tab === k ? 'bg-brand text-white' : 'text-slate-500 hover:text-ink')}><Icon size={13} />{label}</button>
            ))}
          </div>

          {tab === 'edit' ? (
            <div className="space-y-4">
              {draft && (
                <div className="rounded-xl border border-line bg-canvas p-3">
                  <span className="mb-1 block text-xs font-medium text-slate-500">{x.topicLabel}</span>
                  <div className="flex flex-wrap gap-2">
                    <input value={topic} maxLength={300} onChange={(e) => setTopic(e.target.value)} placeholder={x.topicPh} className={field + ' min-w-[12rem] flex-1'} />
                    <button onClick={regenerate} disabled={!!busy} className={btn + ' border border-line bg-white hover:bg-slate-50'}>{spinner('regen', Sparkles)}{x.regenerate}</button>
                  </div>
                </div>
              )}
              <label className="block"><span className="mb-1 block text-xs font-medium text-slate-500">{x.fieldTitle}</span><input value={title} onChange={(e) => setTitle(e.target.value)} disabled={locked} className={field} /></label>
              <label className="block"><span className="mb-1 block text-xs font-medium text-slate-500">{x.fieldBody}</span><textarea value={body} onChange={(e) => setBody(e.target.value)} disabled={locked} rows={13} dir="ltr" className={field + ' resize-y leading-6'}></textarea></label>
              <label className="block"><span className="mb-1 block text-xs font-medium text-slate-500">{x.fieldKey} <span className="font-normal text-slate-400">· {x.keyHint}</span></span><textarea value={key} onChange={(e) => setKey(e.target.value)} disabled={locked} rows={4} dir="ltr" className={field + ' resize-y bg-canvas'}></textarea></label>
            </div>
          ) : (
            <ExerciseView exercise={{ title, body, course_title: course.title, track: course.track, level: course.level, week_start: weekStart }} name={t.ex.sp.hello} />
          )}

          {(exercise.status === 'approved' || exercise.status === 'sent') && (
            <div className="mt-5 rounded-xl border border-line">
              <button onClick={() => setShowSubs((v) => !v)} className="flex w-full items-center justify-between px-4 py-3 text-start text-sm font-semibold">
                <span className="flex items-center gap-2"><Inbox size={16} className="text-brand" />{x.subTitle}{course.submitted > 0 && <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-semibold text-brand">{course.submitted}</span>}</span>
                <span className="text-xs font-medium text-brand">{showSubs ? '–' : x.correct}</span>
              </button>
              {showSubs && <div className="border-t border-line"><ExerciseSubmissions exercise={exercise} course={course} version={course.submitted + ':' + course.toGrade} onChanged={onChanged} /></div>}
            </div>
          )}

          {(exercise.status === 'approved' || exercise.status === 'sent') && (
            <div className="mt-3 rounded-xl border border-line">
              <button onClick={manual ? () => setManual(null) : openManual} className="flex w-full items-center justify-between px-4 py-3 text-start text-sm font-semibold">
                <span className="flex items-center gap-2"><MessageCircle size={16} className="text-emerald-600" />{x.manualTitle}</span>
                <span className="text-xs font-medium text-brand">{manual ? '–' : x.manual}</span>
              </button>
              {manual && (
                <div className="border-t border-line">
                  <p className="px-4 py-2 text-xs text-slate-500">{x.manualHelp}</p>
                  {manual.length === 0 ? <div className="p-4"><Loader size={16} className="animate-spin text-brand" /></div> : (
                    <ul className="divide-y divide-line">
                      {course.students.map((stu) => {
                        const d = manual.find((y) => y.student_id === stu.id);
                        const ok = toWhatsAppNumber(stu.phone) && d;
                        return (
                          <li key={stu.id} className="flex items-center justify-between gap-3 px-4 py-2.5">
                            <div className="min-w-0"><div className="truncate text-sm font-medium">{stu.full_name}</div><div className="text-xs text-slate-500" dir="ltr">{stu.phone}</div></div>
                            {d?.status === 'sent' ? <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700"><Check size={13} />{x.markedSent}</span>
                              : ok ? <button onClick={() => sendOne(stu, d)} className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-700 transition-colors hover:bg-emerald-100"><MessageCircle size={13} />{x.open}</button>
                              : <span className="text-xs text-rose-600">{x.noPhone}</span>}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-line px-6 py-4">
          {!locked && <button onClick={save} disabled={!!busy} className={btn + ' border border-line bg-white hover:bg-slate-50'}>{spinner('save', Check)}{x.save}</button>}
          {draft && <button onClick={approve} disabled={!!busy} className={btn + ' bg-brand text-white shadow-sm shadow-brand/30 hover:bg-indigo-600'}>{spinner('approve', Check)}{x.approve}</button>}
          {exercise.status === 'approved' && <>
            <button onClick={unapprove} disabled={!!busy} className={btn + ' border border-line bg-white hover:bg-slate-50'}>{spinner('unapprove', RotateCcw)}{x.unapprove}</button>
            <button onClick={() => onSend(exercise)} disabled={!!busy} className={btn + ' bg-emerald-600 text-white hover:bg-emerald-700'}><Send size={15} />{x.sendNow}</button>
          </>}
          {draft && <button onClick={remove} disabled={!!busy} className={btn + ' ms-auto text-rose-600 hover:bg-rose-50'}>{spinner('delete', Trash2)}{x.deleteDraft}</button>}
        </div>
      </div>
    </div>
  );
}
