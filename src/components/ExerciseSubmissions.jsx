import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown, Loader, Inbox } from 'lucide-react';
import { listSubmissions, gradeSubmission } from '../lib/db';
import { splitTasks, oneSub } from '../lib/tasks';
import { useToast } from '../lib/toast';
import { useAuth } from '../lib/auth';
import { useLang } from '../lib/lang';

const field = 'w-full rounded-lg border border-line bg-white px-3 py-2 text-sm outline-none transition-all placeholder:text-slate-400 focus:border-brand focus:ring-4 focus:ring-brand/10';

/** Teacher view: every student's answers, with a score out of 20 and a comment the student sees on their link */
export default function ExerciseSubmissions({ exercise, course, version, onChanged }) {
  const { t } = useLang();
  const x = t.ex;
  const toast = useToast();
  const { user } = useAuth();
  const [rows, setRows] = useState(null);
  const [openId, setOpenId] = useState(null);
  const [form, setForm] = useState({ score: '', feedback: '' });
  const [saving, setSaving] = useState(false);
  const parsed = useMemo(() => splitTasks(exercise.body), [exercise.body]);

  const load = useCallback(() => listSubmissions(exercise.id).then(setRows).catch(() => setRows([])), [exercise.id]);
  useEffect(() => { load(); }, [load, version]);

  const byStudent = (id) => { const d = (rows || []).find((r) => r.student_id === id); return d ? { delivery: d, sub: oneSub(d.exercise_submissions) } : { delivery: null, sub: null }; };
  const done = course.students.filter((s) => byStudent(s.id).sub).length;

  const open = (stu) => {
    const { sub } = byStudent(stu.id);
    if (!sub) return;
    setOpenId(openId === stu.id ? null : stu.id);
    setForm({ score: sub.score != null ? String(Number(sub.score)) : '', feedback: sub.feedback || '' });
  };
  const save = async (delivery) => {
    const n = form.score === '' ? null : Number(form.score.replace(',', '.'));
    if (n != null && (Number.isNaN(n) || n < 0 || n > 20)) { toast.error(x.scoreRange); return; }
    setSaving(true);
    try { await gradeSubmission(delivery.id, n, form.feedback.trim() || null, user?.id); toast.success(x.gradeSaved); await load(); onChanged(); setOpenId(null); }
    catch { toast.error(t.msg.genericError); } finally { setSaving(false); }
  };

  if (!rows) return <div className="p-4"><Loader size={16} className="animate-spin text-brand" /></div>;
  if (!done) return <p className="flex items-center gap-2 px-4 py-4 text-sm text-slate-500"><Inbox size={16} />{x.subNone}</p>;
  return (
    <ul className="divide-y divide-line">
      {course.students.map((stu) => {
        const { delivery, sub } = byStudent(stu.id);
        const badge = !sub ? ['bg-slate-100 text-slate-500', x.subWaiting] : sub.graded_at ? ['bg-emerald-50 text-emerald-700', x.subGraded + (sub.score != null ? ' · ' + Number(sub.score) + '/20' : '')] : ['bg-amber-50 text-amber-700', x.subSent];
        const answers = sub?.answers || [];
        return (
          <li key={stu.id}>
            <button onClick={() => open(stu)} disabled={!sub} className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-start disabled:cursor-default">
              <span className="min-w-0 truncate text-sm font-medium">{stu.full_name}</span>
              <span className="flex shrink-0 items-center gap-2"><span className={'rounded-full px-2.5 py-1 text-xs font-semibold ' + badge[0]}>{badge[1]}</span>{sub && <ChevronDown size={15} className={'text-slate-400 transition-transform ' + (openId === stu.id ? 'rotate-180' : '')} />}</span>
            </button>
            {openId === stu.id && sub && (
              <div className="space-y-3 border-t border-line bg-canvas px-4 py-4" dir="ltr">
                {(parsed ? parsed.tasks : [exercise.body]).map((task, i) => (
                  <div key={i}>
                    <p className="whitespace-pre-wrap text-xs leading-5 text-slate-500">{task}</p>
                    <p className={'mt-1 whitespace-pre-wrap rounded-lg border border-line bg-white px-3 py-2 text-sm ' + (answers[i]?.trim() ? 'text-ink' : 'italic text-slate-400')}>{answers[i]?.trim() || x.noAnswer}</p>
                  </div>
                ))}
                <div className="grid gap-3 sm:grid-cols-[8rem_1fr]">
                  <label className="block"><span className="mb-1 block text-xs font-medium text-slate-500">{x.scoreLabel}</span><input value={form.score} onChange={(e) => setForm({ ...form, score: e.target.value })} inputMode="decimal" placeholder="15" className={field} /></label>
                  <label className="block"><span className="mb-1 block text-xs font-medium text-slate-500">{x.feedbackLabel}</span><textarea value={form.feedback} onChange={(e) => setForm({ ...form, feedback: e.target.value })} rows={3} maxLength={2000} className={field + ' resize-y'}></textarea></label>
                </div>
                <button onClick={() => save(delivery)} disabled={saving} className="inline-flex items-center gap-2 rounded-lg bg-brand px-3.5 py-2 text-sm font-semibold text-white transition-colors hover:bg-indigo-600 disabled:opacity-60">{saving ? <Loader size={15} className="animate-spin" /> : <Check size={15} />}{x.saveGrade}</button>
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
