import { useEffect, useMemo, useState } from 'react';
import { Loader, LinkIcon, Send, CheckCircle2, Award } from 'lucide-react';
import { Card } from './ui';
import ExerciseView from './ExerciseView';
import { getExerciseByToken, submitExercise } from '../lib/db';
import { splitTasks } from '../lib/tasks';
import { useLang } from '../lib/lang';

const draftKey = (token) => 'atlas-ex-draft-' + token;
const readDraft = (token) => { try { const v = JSON.parse(localStorage.getItem(draftKey(token)) || 'null'); return Array.isArray(v) ? v : null; } catch { return null; } };
const writeDraft = (token, v) => { try { localStorage.setItem(draftKey(token), JSON.stringify(v)); } catch { /* storage may be blocked */ } };

/** Public page behind the private link a student receives on WhatsApp: /e/<token> */
export default function ExercisePage({ token }) {
  const { t } = useLang();
  const sp = t.ex.sp;
  const [state, setState] = useState({ loading: true, data: null });
  const [answers, setAnswers] = useState([]);
  const [sub, setSub] = useState(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);   // { ok: bool, text }

  useEffect(() => {
    let alive = true;
    setState({ loading: true, data: null });
    getExerciseByToken(token).then((d) => {
      if (!alive) return;
      setState({ loading: false, data: d });
      setSub(d?.submission || null);
      setAnswers(d?.submission?.answers || readDraft(token) || []);
    }).catch(() => alive && setState({ loading: false, data: null }));
    return () => { alive = false; };
  }, [token]);

  const count = useMemo(() => { const p = state.data && splitTasks(state.data.body); return p ? p.tasks.length : 1; }, [state.data]);
  const graded = Boolean(sub?.graded_at);

  const onAnswer = (i, v) => {
    setMsg(null);
    setAnswers((a) => { const n = Array.from({ length: count }, (_, k) => a[k] || ''); n[i] = v; if (!sub) writeDraft(token, n); return n; });
  };
  const send = async () => {
    const payload = Array.from({ length: count }, (_, k) => answers[k] || '');
    if (!payload.some((a) => a.trim())) { setMsg({ ok: false, text: sp.needOne }); return; }
    setBusy(true); setMsg(null);
    try {
      const r = await submitExercise(token, payload);
      if (r === 'ok') { setSub({ answers: payload, submitted_at: new Date().toISOString() }); setMsg({ ok: true, text: sp.submittedMsg }); }
      else if (r === 'graded') { const d = await getExerciseByToken(token); setSub(d?.submission || null); }
      else setMsg({ ok: false, text: r === 'invalid' ? sp.needOne : sp.failed });
    } catch { setMsg({ ok: false, text: sp.failed }); } finally { setBusy(false); }
  };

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

  const when = sub?.submitted_at ? new Intl.DateTimeFormat(t.locale, { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }).format(new Date(sub.submitted_at)) : '';
  const footer = (
    <div className="mt-8 space-y-3 print:hidden">
      {graded && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-emerald-800"><Award size={18} />{sp.gradedTitle}{sub.score != null && <span className="ms-auto text-lg">{Number(sub.score)} {sp.outOf}</span>}</div>
          {sub.feedback && <><p className="mt-3 text-xs font-semibold uppercase tracking-wide text-emerald-700">{sp.teacherFeedback}</p><p className="mt-1 whitespace-pre-wrap text-sm text-slate-800">{sub.feedback}</p></>}
        </div>
      )}
      {!graded && sub && <div className="flex items-start gap-2 rounded-xl border border-indigo-100 bg-indigo-50/60 px-4 py-3 text-sm text-slate-700"><CheckCircle2 size={18} className="mt-0.5 shrink-0 text-brand" /><span><b>{sp.sentOn} {when}.</b> {sp.canEdit}</span></div>}
      {msg && !msg.ok && <p role="alert" className="text-sm font-medium text-rose-600">{msg.text}</p>}
      {!graded && (
        <button onClick={send} disabled={busy} className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-brand px-4 py-3 text-sm font-semibold text-white shadow-sm shadow-brand/30 transition-colors hover:bg-indigo-600 disabled:opacity-70 sm:w-auto">
          {busy ? <Loader size={16} className="animate-spin" /> : <Send size={16} />}{busy ? sp.sending : sub ? sp.resend : sp.submit}
        </button>
      )}
      {!sub && !graded && <p className="text-xs text-slate-500">{sp.instructions}</p>}
    </div>
  );
  return <div className="mx-auto max-w-2xl"><ExerciseView exercise={state.data} name={state.data.student_name} answers={answers} onAnswer={onAnswer} locked={graded} footer={footer} /></div>;
}
