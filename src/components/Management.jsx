import { useState } from 'react';
import { Tabs } from './formKit';
import Finance from './management/Finance';
import Payroll from './management/Payroll';
import Tasks from './management/Tasks';
import Equipment from './management/Equipment';
import { useLang } from '../lib/lang';
import { useAuth } from '../lib/auth';

/** Money tabs (finance, payroll) exist for the admin only; the database refuses everyone else anyway. */
export default function Management() {
  const { t } = useLang();
  const { role } = useAuth();
  const a = t.mg;
  const admin = role === 'admin';
  const all = [{ i: 0, k: 'fin' }, { i: 1, k: 'pay' }, { i: 2, k: 'tasks' }, { i: 3, k: 'eq' }].filter((x) => admin || x.i >= 2);
  const [pos, setPos] = useState(0);
  const cur = all[Math.min(pos, all.length - 1)].k;
  return (
    <>
      <div><h1 className="text-2xl font-semibold tracking-tight">{a.title}</h1><p className="mt-1 max-w-2xl text-sm text-slate-500">{a.sub}</p></div>
      <Tabs tabs={all.map((x) => a.tabs[x.i])} value={pos} onChange={setPos} />
      {cur === 'fin' ? <Finance /> : cur === 'pay' ? <Payroll /> : cur === 'tasks' ? <Tasks /> : <Equipment />}
    </>
  );
}
