import { useMemo, useState } from 'react';
import { Plus, Search, FileQuestion, Pencil, Trash2, AlertTriangle, BookOpen, Headphones, X } from 'lucide-react';
import { Card } from '../ui';
import { Modal, Field, Empty, inputCls, btnPrimary, btnGhost } from '../formKit';
import { LEVELS, fill, builderError } from './shared';
import { saveBankQuestion, deleteBankQuestion, setQuestionActive } from '../../lib/db';
import { useLang } from '../../lib/lang';
import { useToast } from '../../lib/toast';

/** a question that students find too hard / too easy / that almost nobody gets right (needs 10+ answers) */
export function flagOf(q, st) {
  if (!st || st.answered < 10) return null;
  const pct = Math.round((st.right_count / st.answered) * 100);
  if (pct < 10) return 'flagKey';
  if (q.level <= 1 && pct < 35) return 'flagHard';
  if (q.level >= 3 && pct > 90) return 'flagEasy';
  return null;
}

export default function QuestionsTab({ code, data, reload }) {
  const { t } = useLang();
  const a = t.tb;
  const toast = useToast();
  const [lvl, setLvl] = useState('');
  const [kind, setKind] = useState('');
  const [status, setStatus] = useState(0);
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState(null);
  const perLevel = data.settings.config?.per_level ?? 3;
  const stats = useMemo(() => Object.fromEntries((data.stats || []).map((s) => [s.question_id, s])), [data.stats]);
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return data.questions.filter((x) => (lvl === '' || x.level === Number(lvl)) && (!kind || x.kind === kind) && (status === 0 || (status === 1 ? x.active : !x.active)) && (!s || x.prompt.toLowerCase().includes(s)));
  }, [data.questions, lvl, kind, status, q]);
  const count = (l) => data.questions.filter((x) => x.active && x.level === l && (x.kind === 'g' || x.kind === 'v')).length;
  const kindLabel = a.kinds;
  const KindIcon = { r: BookOpen, l: Headphones };

  const toggle = async (x) => {
    try { await setQuestionActive(x.id, !x.active); reload(); } catch (e) { toast.error(builderError(e, a) || t.msg.genericError); }
  };

  return (
    <>
      <Card className="p-4">
        <div className="text-sm font-semibold">{a.coverage}</div>
        <p className="mt-0.5 text-xs text-slate-500">{fill(a.coverageHelp, { n: perLevel })}</p>
        <ul className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-6">
          {LEVELS.map((l, i) => { const n = count(i); const low = n < perLevel; return (
            <li key={l} className={'rounded-lg border px-3 py-2 text-center ' + (low ? 'border-amber-200 bg-amber-50' : 'border-line bg-white')}>
              <div className="text-xs font-semibold text-slate-500">{l}</div>
              <div className={'text-lg font-semibold ' + (low ? 'text-amber-700' : 'text-ink')}>{n || a.coverageNone}</div>
            </li>); })}
        </ul>
      </Card>
      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-4">
          <div className="relative min-w-[12rem] flex-1"><Search size={16} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-slate-400" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={a.search} aria-label={a.search} className={inputCls + ' ps-9'} /></div>
          <select value={lvl} onChange={(e) => setLvl(e.target.value)} className={inputCls + ' !w-auto'} aria-label={a.colLevel}><option value="">{a.fLevel}</option>{LEVELS.map((l, i) => <option key={l} value={i}>{l}</option>)}</select>
          <select value={kind} onChange={(e) => setKind(e.target.value)} className={inputCls + ' !w-auto'} aria-label={a.colType}><option value="">{a.fKind}</option>{Object.keys(kindLabel).map((k) => <option key={k} value={k}>{kindLabel[k]}</option>)}</select>
          <select value={status} onChange={(e) => setStatus(Number(e.target.value))} className={inputCls + ' !w-auto'} aria-label={a.colActive}>{a.fStatus.map((s, i) => <option key={s} value={i}>{s}</option>)}</select>
          <button onClick={() => setEdit({})} className={btnPrimary}><Plus size={16} />{a.addQuestion}</button>
        </div>
        {!rows.length ? <Empty icon={FileQuestion} title={a.noQuestions} help={a.noQuestionsHelp} />
          : (
            <div className="overflow-x-auto"><table className="w-full text-sm">
              <thead className="border-b border-line text-xs text-slate-500"><tr>{[a.colQuestion, a.colLevel, a.colType, a.colPoints, a.colStats, a.colActive, ''].map((h, i) => <th key={i} className="px-4 py-2.5 text-start font-medium">{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-line">{rows.map((x) => {
                const st = stats[x.id]; const fl = flagOf(x, st); const KI = KindIcon[x.kind];
                return (
                  <tr key={x.id} className={x.active ? '' : 'bg-slate-50/60 text-slate-400'}>
                    <td className="max-w-md px-4 py-3" dir="auto"><div className="line-clamp-2">{x.prompt}</div>{fl && <div className="mt-1 flex items-start gap-1 text-xs text-amber-700"><AlertTriangle size={12} className="mt-0.5 shrink-0" />{a[fl]}</div>}</td>
                    <td className="px-4 py-3"><span className="rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-brand ring-1 ring-inset ring-indigo-600/20">{LEVELS[x.level]}</span></td>
                    <td className="whitespace-nowrap px-4 py-3"><span className="inline-flex items-center gap-1">{KI && <KI size={13} />}{kindLabel[x.kind]}</span></td>
                    <td className="px-4 py-3">{x.points}</td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500">{st && st.answered ? fill(a.statsLine, { n: st.answered, p: Math.round((st.right_count / st.answered) * 100) }) : a.statsNone}</td>
                    <td className="px-4 py-3"><button type="button" role="switch" aria-checked={x.active} aria-label={a.colActive} onClick={() => toggle(x)} className={'relative h-5 w-9 rounded-full transition-colors ' + (x.active ? 'bg-brand' : 'bg-slate-300')}><span className={'absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ' + (x.active ? 'start-[1.1rem]' : 'start-0.5')} /></button></td>
                    <td className="px-4 py-3 text-end"><button onClick={() => setEdit(x)} className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100" aria-label={a.qEdit}><Pencil size={15} /></button></td>
                  </tr>);
              })}</tbody></table></div>
          )}
      </Card>
      {edit && <QuestionModal code={code} q={edit} passages={data.passages} onClose={() => setEdit(null)} onDone={() => { setEdit(null); reload(); }} />}
    </>
  );
}

export function QuestionModal({ code, q, passages, onClose, onDone }) {
  const { t } = useLang();
  const a = t.tb;
  const toast = useToast();
  const isNew = !q.id;
  const [f, setF] = useState({ kind: q.kind || 'g', level: q.level ?? 0, passage_id: q.passage_id ?? '', prompt: q.prompt || '', options: q.options ? [...q.options] : ['', '', ''], correct: q.correct ?? -1, points: q.points ?? 1, active: q.active ?? true });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [confirm, setConfirm] = useState(false);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const needPassage = f.kind === 'r' || f.kind === 'l';
  const choices = passages.filter((p) => p.kind === (f.kind === 'r' ? 'reading' : 'listening'));
  const ps = needPassage ? passages.find((p) => p.id === Number(f.passage_id)) : null;
  const setOpt = (i, v) => setF((x) => ({ ...x, options: x.options.map((o, k) => (k === i ? v : o)) }));
  const delOpt = (i) => setF((x) => ({ ...x, options: x.options.filter((_, k) => k !== i), correct: x.correct === i ? -1 : x.correct > i ? x.correct - 1 : x.correct }));

  const submit = async () => {
    const opts = f.options.map((o) => o.trim());
    if (f.prompt.trim().length < 2) return setErr(a.errPrompt);
    if (opts.length < 2 || opts.length > 5 || opts.some((o) => !o)) return setErr(a.errOptions);
    if (f.correct < 0 || f.correct >= opts.length) return setErr(a.errCorrect);
    if (needPassage && !ps) return setErr(a.errPassage);
    setErr(''); setBusy(true);
    try {
      await saveBankQuestion({ id: q.id, language: code, kind: f.kind, level: ps ? ps.level : Number(f.level), passage_id: ps ? ps.id : null, prompt: f.prompt.trim(), options: opts, correct: f.correct, points: Number(f.points) || 1, active: f.active });
      toast.success(a.saved); onDone();
    } catch (e) { setErr(builderError(e, a) || t.msg.genericError); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!confirm) { setConfirm(true); return; }
    setBusy(true);
    try { await deleteBankQuestion(q.id); toast.success(a.deleted); onDone(); } catch (e) { setErr(builderError(e, a) || t.msg.genericError); setConfirm(false); } finally { setBusy(false); }
  };

  return (
    <Modal wide title={isNew ? a.qNew : a.qEdit} onClose={onClose} onSubmit={submit} busy={busy} saveLabel={a.save} cancelLabel={a.cancel} closeLabel={t.mk.tr.close}
      footerExtra={!isNew && <button type="button" onClick={remove} disabled={busy} className={btnGhost + ' !text-rose-600'}><Trash2 size={15} />{confirm ? a.confirmDelete : a.delete}</button>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={a.type}><select value={f.kind} disabled={!isNew} onChange={(e) => setF((x) => ({ ...x, kind: e.target.value, passage_id: '' }))} className={inputCls}>{Object.keys(a.kinds).map((k) => <option key={k} value={k}>{a.kinds[k]}</option>)}</select></Field>
        {needPassage
          ? <Field label={a.passage}><select value={f.passage_id} onChange={(e) => set('passage_id', e.target.value)} className={inputCls}><option value="">{a.choosePassage}</option>{choices.map((p) => <option key={p.id} value={p.id}>{(p.title || (p.body || p.audio_path || '').slice(0, 40)) + ' · ' + LEVELS[p.level]}</option>)}</select></Field>
          : <Field label={a.level}><select value={f.level} onChange={(e) => set('level', Number(e.target.value))} className={inputCls}>{LEVELS.map((l, i) => <option key={l} value={i}>{l}</option>)}</select></Field>}
      </div>
      {needPassage && !choices.length && <p className="text-sm text-amber-700">{a.noPassageYet}</p>}
      <Field label={a.prompt}><textarea value={f.prompt} onChange={(e) => set('prompt', e.target.value)} rows={2} maxLength={500} placeholder={a.promptPh} dir="auto" className={inputCls} /></Field>
      <fieldset>
        <legend className="mb-1 text-xs font-medium text-slate-500">{a.options} · {a.correctMark}</legend>
        <ul className="space-y-2">
          {f.options.map((o, i) => (
            <li key={i} className="flex items-center gap-2">
              <input type="radio" name="correct" checked={f.correct === i} onChange={() => set('correct', i)} aria-label={a.correctMark + ' ' + (i + 1)} className="h-4 w-4 accent-indigo-600" />
              <input value={o} onChange={(e) => setOpt(i, e.target.value)} maxLength={200} placeholder={a.optionPh + ' ' + 'ABCDE'[i]} aria-label={a.optionPh + ' ' + 'ABCDE'[i]} dir="auto" className={inputCls} />
              {f.options.length > 2 && <button type="button" onClick={() => delOpt(i)} className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100" aria-label={a.removeOption}><X size={15} /></button>}
            </li>))}
        </ul>
        {f.options.length < 5 && <button type="button" onClick={() => setF((x) => ({ ...x, options: [...x.options, ''] }))} className="mt-2 text-sm font-medium text-brand hover:underline">+ {a.addOption}</button>}
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={a.points}><input type="number" min={1} max={10} value={f.points} onChange={(e) => set('points', e.target.value)} className={inputCls} /><span className="mt-1 block text-xs text-slate-400">{a.pointsHelp}</span></Field>
        <label className="flex items-center gap-2 self-end pb-2 text-sm"><input type="checkbox" checked={f.active} onChange={(e) => set('active', e.target.checked)} className="h-4 w-4 accent-indigo-600" />{a.active}</label>
      </div>
      {err && <div role="alert" className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-800"><AlertTriangle size={16} className="mt-0.5 shrink-0" />{err}</div>}
    </Modal>
  );
}
