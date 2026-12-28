import { useCallback, useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { Tabs, LoadError, inputCls, btnGhost } from './formKit';
import { Skeleton } from './ui';
import QuestionsTab from './builder/QuestionsTab';
import PassagesTab from './builder/PassagesTab';
import ScoringTab from './builder/ScoringTab';
import { LANG_CODES } from './builder/shared';
import { useLive } from '../lib/useLive';
import { listBankQuestions, listBankPassages, questionStats, getPlacementSettings } from '../lib/db';
import { useLang } from '../lib/lang';

/** Page where teachers, office staff and the admin write the placement-test questions and set the pass marks */
export default function TestBuilder() {
  const { t } = useLang();
  const a = t.tb;
  const [tab, setTab] = useState(0);
  const [code, setCode] = useState('en');
  const load = useCallback(async () => {
    const [questions, passages, settings, stats] = await Promise.all([
      listBankQuestions(code), listBankPassages(code), getPlacementSettings(code), questionStats(code).catch(() => [])
    ]);
    return { code, questions, passages, settings, stats };
  }, [code]);
  const { data, loading, error, reload } = useLive(load, []);
  const props = { code, data, reload };

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h1 className="text-2xl font-semibold tracking-tight">{a.title}</h1><p className="mt-1 max-w-2xl text-sm text-slate-500">{a.sub}</p></div>
        <div className="flex flex-wrap items-center gap-2">
          <select value={code} onChange={(e) => setCode(e.target.value)} className={inputCls + ' !w-auto'} aria-label={t.pt.pick}>
            {LANG_CODES.map((c) => <option key={c} value={c}>{t.pt.langs[c]}</option>)}
          </select>
          <a href="/test" target="_blank" rel="noopener noreferrer" className={btnGhost} title={a.previewNote}><ExternalLink size={15} />{a.preview}</a>
        </div>
      </div>
      <Tabs tabs={a.tabs} value={tab} onChange={setTab} />
      {(loading && !data) || (data && data.code !== code && !error) ? <div className="space-y-3">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-14" />)}</div>
        : error && !data ? <LoadError t={t} onRetry={reload} />
        : tab === 0 ? <QuestionsTab key={code} {...props} />
        : tab === 1 ? <PassagesTab key={code} {...props} />
        : <ScoringTab key={code} {...props} />}
    </>
  );
}
