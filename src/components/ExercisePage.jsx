import { useEffect, useState } from 'react';
import { Loader, LinkIcon } from 'lucide-react';
import { Card } from './ui';
import ExerciseView from './ExerciseView';
import { getExerciseByToken } from '../lib/db';
import { useLang } from '../lib/lang';

/** Public page behind the private link a student receives on WhatsApp: /e/<token> */
export default function ExercisePage({ token }) {
  const { t } = useLang();
  const sp = t.ex.sp;
  const [state, setState] = useState({ loading: true, data: null });
  useEffect(() => {
    let alive = true;
    setState({ loading: true, data: null });
    getExerciseByToken(token).then((d) => alive && setState({ loading: false, data: d })).catch(() => alive && setState({ loading: false, data: null }));
    return () => { alive = false; };
  }, [token]);

  if (state.loading) return <div className="flex items-center justify-center gap-3 py-20 text-sm text-slate-500"><Loader size={18} className="animate-spin text-brand" />{sp.loading}</div>;
  if (!state.data) {
    return (
      <Card className="mx-auto max-w-md p-8 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-500"><LinkIcon size={22} /></div>
        <p className="mt-4 font-medium">{sp.notFound}</p>
        <p className="mt-1 text-sm text-slate-500">{sp.notFoundHelp}</p>
      </Card>
    );
  }
  return <div className="mx-auto max-w-2xl"><ExerciseView exercise={state.data} name={state.data.student_name} /></div>;
}
