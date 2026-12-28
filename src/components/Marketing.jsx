import { useState } from 'react';
import { Tabs } from './formKit';
import Leads from './marketing/Leads';
import Campaigns from './marketing/Campaigns';
import PlanTab from './marketing/PlanTab';
import ResultsTab from './marketing/ResultsTab';
import TestResults from './marketing/TestResults';
import { useLang } from '../lib/lang';

export default function Marketing() {
  const { t } = useLang();
  const a = t.mk;
  const [tab, setTab] = useState(0);
  return (
    <>
      <div><h1 className="text-2xl font-semibold tracking-tight">{a.title}</h1><p className="mt-1 max-w-2xl text-sm text-slate-500">{a.sub}</p></div>
      <Tabs tabs={a.tabs} value={tab} onChange={setTab} />
      {tab === 0 ? <Leads /> : tab === 1 ? <Campaigns /> : tab === 2 ? <PlanTab /> : tab === 3 ? <ResultsTab /> : <TestResults />}
    </>
  );
}
