import { useMemo, useState } from 'react';
import { Check, AlertTriangle, Loader, Info } from 'lucide-react';
import { Card } from '../ui';
import { Field, inputCls, btnPrimary } from '../formKit';
import { LEVELS, fill } from './shared';
import { savePlacementSettings } from '../../lib/db';
import { useLang } from '../../lib/lang';
import { useToast } from '../../lib/toast';

const DEFAULT_TH = [0, 60, 60, 60, 65, 70];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));

export default function ScoringTab({ code, data, reload }) {
  const { t } = useLang();
  const a = t.tb;
  const toast = useToast();
  const c0 = data.settings.config || {};
  const [cfg, setCfg] = useState({ per_level: c0.per_level ?? 3, reading_passages: c0.reading_passages ?? 1, listening_passages: c0.listening_passages ?? 0, writing_enabled: c0.writing_enabled ?? true, time_limit_min: c0.time_limit_min ?? 20 });
  const [th, setTh] = useState(() => LEVELS.map((_, i) => { const r = (data.settings.thresholds || []).find((x) => x.level === i); return r ? r.min_pct : DEFAULT_TH[i]; }));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const set = (k, v) => setCfg((x) => ({ ...x, [k]: v }));

  const gv = (l) => data.questions.filter((x) => x.active && x.level === l && (x.kind === 'g' || x.kind === 'v'));
  const warns = useMemo(() => LEVELS.flatMap((l, i) => {
    const n = gv(i).length;
    if (n === 0) return [fill(a.warnNone, { l })];
    if (n < Number(cfg.per_level)) return [fill(a.warnFew, { l, n, k: cfg.per_level })];
    return [];
  }), [data.questions, cfg.per_level]); // eslint-disable-line react-hooks/exhaustive-deps
  const totalQ = LEVELS.reduce((n, _, i) => n + Math.min(Number(cfg.per_level), gv(i).length), 0);
  const totalP = LEVELS.reduce((n, _, i) => n + [...gv(i)].sort((x, y) => y.points - x.points).slice(0, Number(cfg.per_level)).reduce((s, q) => s + q.points, 0), 0);

  const save = async () => {
    setBusy(true); setErr('');
    try {
      await savePlacementSettings(code, { per_level: clamp(cfg.per_level, 1, 6), reading_passages: clamp(cfg.reading_passages, 0, 3), listening_passages: clamp(cfg.listening_passages, 0, 3), writing_enabled: !!cfg.writing_enabled, time_limit_min: clamp(cfg.time_limit_min, 5, 90) }, th.map((m, i) => ({ level: i, min_pct: i === 0 ? 0 : clamp(m, 1, 100) })));
      toast.success(a.settingsSaved); reload();
    } catch (e) { setErr(t.msg.genericError); } finally { setBusy(false); }
  };

  return (
    <>
      <Card className="space-y-5 p-5">
        <h2 className="text-base font-semibold">{a.sTitle}</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label={a.perLevel}><input type="number" min={1} max={6} value={cfg.per_level} onChange={(e) => set('per_level', e.target.value)} className={inputCls} /></Field>
          <Field label={a.readingN}><input type="number" min={0} max={3} value={cfg.reading_passages} onChange={(e) => set('reading_passages', e.target.value)} className={inputCls} /></Field>
          <Field label={a.listeningN}><input type="number" min={0} max={3} value={cfg.listening_passages} onChange={(e) => set('listening_passages', e.target.value)} className={inputCls} /></Field>
          <Field label={a.timeLimit}><input type="number" min={5} max={90} value={cfg.time_limit_min} onChange={(e) => set('time_limit_min', e.target.value)} className={inputCls} /></Field>
        </div>
        <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={cfg.writing_enabled} onChange={(e) => set('writing_enabled', e.target.checked)} className="h-4 w-4 accent-indigo-600" />{a.writing}</label>
        <div>
          <h3 className="text-sm font-semibold">{a.passMarks}</h3>
          <p className="mt-0.5 max-w-2xl text-xs text-slate-500">{a.passHelp}</p>
          <ul className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {LEVELS.map((l, i) => (
              <li key={l} className="rounded-lg border border-line p-3">
                <div className="text-xs font-semibold text-slate-500">{l}</div>
                {i === 0 ? <div className="mt-1 text-xs text-slate-500">{a.startsHere}</div>
                  : <div className="mt-1 flex items-center gap-1"><input type="number" min={1} max={100} value={th[i]} onChange={(e) => setTh((x) => x.map((v, k) => (k === i ? e.target.value : v)))} aria-label={a.passMarks + ' ' + l} className={inputCls + ' !px-2 !py-1.5'} /><span className="text-sm text-slate-500">{a.pct}</span></div>}
              </li>))}
          </ul>
        </div>
        <div className="rounded-lg bg-slate-50 p-3 text-sm text-slate-600">
          <div>{fill(a.summary, { q: totalQ, p: totalP })} {fill(a.summaryPass, { r: cfg.reading_passages, l: cfg.listening_passages })}</div>
          <div className="mt-2 flex items-start gap-2 text-xs text-slate-500"><Info size={14} className="mt-0.5 shrink-0" />{a.accuracyTip}</div>
        </div>
        {warns.length ? <ul className="space-y-1 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">{warns.map((w) => <li key={w} className="flex items-start gap-2"><AlertTriangle size={14} className="mt-0.5 shrink-0" />{w}</li>)}</ul>
          : <p className="flex items-center gap-2 text-sm text-emerald-700"><Check size={15} />{a.allGood}</p>}
        {err && <div role="alert" className="text-sm text-rose-700">{err}</div>}
        <button onClick={save} disabled={busy} className={btnPrimary}>{busy && <Loader size={15} className="animate-spin" />}{a.saveSettings}</button>
      </Card>
    </>
  );
}
