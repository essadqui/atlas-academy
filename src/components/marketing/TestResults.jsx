import { useCallback, useEffect, useMemo, useState } from 'react';
import { Search, ClipboardCheck, MessageCircle, Check, X, Loader } from 'lucide-react';
import { Card, Skeleton } from '../ui';
import { Modal, Empty, LoadError, inputCls, btnGhost } from '../formKit';
import { useLive } from '../../lib/useLive';
import { listPlacementResults, placementResultDetail, deletePlacementResult } from '../../lib/db';
import { toWhatsAppNumber } from '../../lib/phone';
import { useLang } from '../../lib/lang';
import { useToast } from '../../lib/toast';

const LANGS = ['German', 'French', 'English', 'Spanish'];
const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const overall = (r) => { const v = [r.mcq_score, r.writing_score].filter((x) => x != null); return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length) : null; };

export default function TestResults() {
  const { t } = useLang();
  const a = t.mk.tr;
  const { data, loading, error, reload } = useLive(listPlacementResults, ['placement_results']);
  const [q, setQ] = useState('');
  const [lang, setLang] = useState('');
  const [lvl, setLvl] = useState('');
  const [sel, setSel] = useState(null);
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (data || []).filter((r) => (!lang || r.language === lang) && (!lvl || r.cefr_level === lvl) && (!s || r.full_name.toLowerCase().includes(s) || r.phone.replace(/\s/g, '').includes(s.replace(/\s/g, ''))));
  }, [data, q, lang, lvl]);
  const avg = rows.length ? Math.round(rows.reduce((n, r) => n + (overall(r) || 0), 0) / rows.length) : null;
  const fmtDate = (d) => new Intl.DateTimeFormat(t.locale, { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(d));

  return (
    <>
      <p className="text-sm text-slate-500">{a.sub}</p>
      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-4">
          <div className="relative min-w-[12rem] flex-1"><Search size={16} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-slate-400" /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={a.search} aria-label={a.search} className={inputCls + ' ps-9'} /></div>
          <select value={lang} onChange={(e) => setLang(e.target.value)} className={inputCls + ' !w-auto'} aria-label={a.colLang}><option value="">{a.allLangs}</option>{LANGS.map((l) => <option key={l} value={l}>{l}</option>)}</select>
          <select value={lvl} onChange={(e) => setLvl(e.target.value)} className={inputCls + ' !w-auto'} aria-label={a.colLevel}><option value="">{a.allLevels}</option>{LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}</select>
          {!!rows.length && <span className="text-xs text-slate-500">{rows.length} {a.count} · {a.avg}: <b className="text-ink">{avg}%</b></span>}
        </div>
        {loading && !data ? <div className="space-y-3 p-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-12" />)}</div>
          : error && !data ? <LoadError t={t} onRetry={reload} />
          : !rows.length ? <Empty icon={ClipboardCheck} title={a.none} help={a.noneHelp} />
          : (
            <div className="overflow-x-auto"><table className="w-full text-sm">
              <thead className="border-b border-line text-xs text-slate-500"><tr>{[a.colPerson, a.colDate, a.colLang, a.colLevel, a.colScore].map((h) => <th key={h} className="px-4 py-2.5 text-start font-medium">{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-line">{rows.map((r) => (
                <tr key={r.id} className="cursor-pointer hover:bg-slate-50" onClick={() => setSel(r)}>
                  <td className="px-4 py-3"><div className="font-medium">{r.full_name}</div><div className="text-xs text-slate-500" dir="ltr">{r.phone}</div></td>
                  <td className="whitespace-nowrap px-4 py-3 text-slate-600">{fmtDate(r.created_at)}</td>
                  <td className="px-4 py-3 text-slate-600">{r.language}</td>
                  <td className="px-4 py-3"><span className="rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-brand ring-1 ring-inset ring-indigo-600/20">{r.cefr_level}</span></td>
                  <td className="px-4 py-3 font-medium">{overall(r) != null ? overall(r) + '%' : '—'}</td></tr>
              ))}</tbody></table></div>
          )}
      </Card>
      {sel && <Detail r={sel} onClose={() => setSel(null)} onDeleted={reload} />}
    </>
  );
}

function Detail({ r, onClose, onDeleted }) {
  const { t } = useLang();
  const a = t.mk.tr;
  const toast = useToast();
  const [ans, setAns] = useState(null);
  const load = useCallback(() => placementResultDetail(r.id).then(setAns).catch(() => setAns([])), [r.id]);
  useEffect(() => { load(); }, [load]);
  const wa = toWhatsAppNumber(r.phone);
  const bars = [[a.grammar, r.grammar_score], [a.vocabulary, r.vocabulary_score], [a.reading, r.reading_score], [a.listening, r.listening_score], [a.writing, r.writing_score], [a.mcq, r.mcq_score]].filter((b) => b[1] != null);
  const kind = { g: a.kindG, v: a.kindV, r: a.kindR, l: a.listening };
  const [sure, setSure] = useState(false);
  const remove = async () => { if (!sure) { setSure(true); return; } try { await deletePlacementResult(r.id); toast.success(a.deleted); onDeleted && onDeleted(); onClose(); } catch { toast.error(t.msg.genericError); setSure(false); } };
  const ls = r.level_scores ? LEVELS.map((l, i) => [l, r.level_scores[i] ?? r.level_scores[String(i)]]).filter((x) => x[1] != null) : [];
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-0 backdrop-blur-sm sm:items-center sm:p-4" onClick={onClose}>
      <div className="pop flex max-h-[92vh] w-full max-w-2xl flex-col rounded-t-2xl border border-line bg-white shadow-2xl sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3 border-b border-line px-6 py-4">
          <div><h3 className="text-lg font-semibold">{r.full_name}</h3><div className="text-sm text-slate-500" dir="ltr">{r.phone} · {r.language} · {new Intl.DateTimeFormat(t.locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(r.created_at))}</div></div>
          <div className="text-end"><div className="text-2xl font-bold text-brand">{r.cefr_level}</div><div className="text-xs text-slate-500">{r.confidence != null ? a.confidence + ' ' + r.confidence + '%' : ''}</div></div>
        </div>
        <div className="space-y-5 overflow-y-auto px-6 py-5">
          <ul className="grid gap-3 sm:grid-cols-2">
            {bars.map(([label, v]) => <li key={label}><div className="mb-1 flex justify-between text-sm"><span>{label}</span><b>{v}%</b></div><div className="h-1.5 rounded-full bg-slate-100"><div className="h-full rounded-full bg-brand" style={{ width: v + '%' }} /></div></li>)}
          </ul>
          {!!ls.length && <div><h4 className="text-sm font-semibold">{a.levelScores}</h4><ul className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-6">{ls.map(([l, v]) => <li key={l} className="rounded-lg border border-line px-2 py-1.5 text-center"><div className="text-xs text-slate-500">{l}</div><div className="text-sm font-semibold">{v}%</div></li>)}</ul></div>}
          {r.feedback && <div><h4 className="text-sm font-semibold">{a.feedback}</h4><p className="mt-1 text-sm text-slate-600">{r.feedback}</p><p className="mt-1 text-xs text-slate-400">{r.ai_graded ? a.ai : a.rules}</p></div>}
          {r.writing_sample && <div><h4 className="text-sm font-semibold">{a.sample}</h4><p className="mt-1 whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-sm" dir="auto">{r.writing_sample}</p></div>}
          <div>
            <h4 className="text-sm font-semibold">{a.answers}</h4>
            {ans === null ? <Loader size={16} className="mt-2 animate-spin text-slate-400" />
              : !ans.length ? <p className="mt-1 text-sm text-slate-500">{a.noAnswers}</p>
              : <ul className="mt-2 divide-y divide-line rounded-lg border border-line">{ans.map((x) => (
                <li key={x.pos} className="flex items-start gap-3 px-3 py-2 text-sm">
                  <span className={'mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full ' + (x.correct ? 'bg-emerald-100 text-emerald-700' : 'bg-rose-100 text-rose-700')} title={x.correct ? a.right : a.wrong}>{x.correct ? <Check size={12} /> : <X size={12} />}</span>
                  <span className="min-w-0 flex-1" dir="auto">{x.prompt}{!x.correct && x.right_answer && <span className="mt-0.5 block text-xs text-slate-500">{a.chose}: {x.chosen || '—'} · {a.correctAnswer}: {x.right_answer}</span>}</span>
                  <span className="shrink-0 text-xs text-slate-400">{kind[x.kind]} · {a.level} {LEVELS[x.lvl]}</span></li>
              ))}</ul>}
          </div>
        </div>
        <div className="flex items-center gap-2 border-t border-line px-6 py-4">
          {wa && <a href={'https://wa.me/' + wa} target="_blank" rel="noopener noreferrer" className={btnGhost + ' !text-emerald-700'}><MessageCircle size={16} />{a.whatsapp}</a>}
          <button onClick={remove} className={btnGhost + ' !text-rose-600'}>{sure ? a.confirmDelete : a.delete}</button>
          <span className="flex-1" /><button onClick={onClose} className={btnGhost}>{a.close}</button>
        </div>
      </div>
    </div>
  );
}
