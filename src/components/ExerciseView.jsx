import { useMemo } from 'react';
import { Printer } from 'lucide-react';
import { Card } from './ui';
import { trackOf, trackLabel } from '../timetableData';
import { splitTasks } from '../lib/tasks';
import { useLang } from '../lib/lang';

const box = 'mt-3 w-full resize-y rounded-lg border border-line bg-canvas px-3 py-2 text-[15px] leading-6 outline-none transition-all placeholder:text-slate-400 focus:border-brand focus:bg-white focus:ring-4 focus:ring-brand/10 disabled:bg-slate-50 disabled:text-slate-600 print:hidden';

/**
 * What a student sees: used by the public link page and by the teacher's "Student preview" tab.
 * With `onAnswer`, every numbered task gets its own answer box.
 */
export default function ExerciseView({ exercise, name, answers, onAnswer, locked = false, footer = null }) {
  const { t } = useLang();
  const sp = t.ex.sp;
  const tr = trackOf(exercise.track);
  const week = new Intl.DateTimeFormat(t.locale, { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(exercise.week_start + 'T00:00:00'));
  const parsed = useMemo(() => splitTasks(exercise.body), [exercise.body]);
  const lang = tr.code || 'en';
  const textBox = (i, rows) => (
    <textarea value={(answers && answers[i]) || ''} onChange={(e) => onAnswer(i, e.target.value)} disabled={locked} rows={rows} maxLength={3000} dir="ltr" lang={lang} placeholder={sp.answerPh} aria-label={sp.answerPh + ' ' + (i + 1)} className={box}></textarea>
  );
  return (
    <Card className="overflow-hidden print:border-0 print:shadow-none">
      <div className={'h-1.5 print:hidden ' + tr.bar}></div>
      <div className="p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs font-medium">
            <span className={'rounded-full px-2.5 py-1 ' + tr.block.split(' ').slice(0, 3).join(' ')}>{exercise.course_title}</span>
            <span className="text-slate-500">{trackLabel(t, exercise.track)}{exercise.level ? ' · ' + exercise.level : ''} · {sp.weekOf} {week}</span>
          </div>
          <button onClick={() => window.print()} className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-white px-3 py-1.5 text-xs font-medium transition-colors hover:bg-slate-50 print:hidden"><Printer size={14} />{sp.print}</button>
        </div>
        {name && <p className="mt-5 text-sm text-slate-500">{sp.hello} <b className="text-ink">{name}</b></p>}
        <h1 className="mt-2 text-2xl font-semibold tracking-tight" dir="ltr" lang={lang}>{exercise.title}</h1>
        {onAnswer && parsed ? (
          <div className="mt-6 space-y-6" dir="ltr" lang={lang}>
            {parsed.intro && <div className="whitespace-pre-wrap text-[15px] leading-7 text-slate-800">{parsed.intro}</div>}
            {parsed.tasks.map((task, i) => (
              <div key={i}><div className="whitespace-pre-wrap text-[15px] leading-7 text-slate-800">{task}</div>{textBox(i, 3)}</div>
            ))}
          </div>
        ) : onAnswer ? (
          <div className="mt-6" dir="ltr" lang={lang}>
            <div className="whitespace-pre-wrap text-[15px] leading-7 text-slate-800">{exercise.body}</div>
            {textBox(0, 8)}
          </div>
        ) : (
          <div className="mt-6 whitespace-pre-wrap text-[15px] leading-7 text-slate-800" dir="ltr" lang={lang}>{exercise.body}</div>
        )}
        {footer}
      </div>
    </Card>
  );
}
