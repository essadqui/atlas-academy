import { Printer } from 'lucide-react';
import { Card } from './ui';
import { trackOf, trackLabel } from '../timetableData';
import { useLang } from '../lib/lang';

/** What a student sees: used by the public link page and by the teacher's "Student preview" tab */
export default function ExerciseView({ exercise, name }) {
  const { t } = useLang();
  const sp = t.ex.sp;
  const tr = trackOf(exercise.track);
  const week = new Intl.DateTimeFormat(t.locale, { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(exercise.week_start + 'T00:00:00'));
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
        <h1 className="mt-2 text-2xl font-semibold tracking-tight" dir="ltr" lang={tr.code || 'en'}>{exercise.title}</h1>
        <div className="mt-6 whitespace-pre-wrap text-[15px] leading-7 text-slate-800" dir="ltr" lang={tr.code || 'en'}>{exercise.body}</div>
      </div>
    </Card>
  );
}
