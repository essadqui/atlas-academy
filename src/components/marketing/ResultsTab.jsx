import { useCallback, useState } from 'react';
import { TrendingUp } from 'lucide-react';
import { Card, Skeleton } from '../ui';
import { Empty, LoadError, inputCls, todayStr } from '../formKit';
import { useLive } from '../../lib/useLive';
import { marketingReport } from '../../lib/db';
import { useLang } from '../../lib/lang';

const TABLES = ['leads', 'campaigns', 'expenses'];
const rangeFor = (i) => {
  const to = todayStr();
  if (i === 2) return [to.slice(0, 4) + '-01-01', to];
  return [new Date(Date.now() - (i === 0 ? 29 : 89) * 864e5).toISOString().slice(0, 10), to];
};

export default function ResultsTab() {
  const { t, fmt } = useLang();
  const a = t.mk;
  const [p, setP] = useState(1);
  const load = useCallback(() => marketingReport(...rangeFor(p)), [p]);
  const { data, loading, error, reload } = useLive(load, TABLES);
  const pct = (v) => (v == null ? '—' : v + '%');
  const bar = (v) => <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100"><div className="h-full rounded-full bg-brand" style={{ width: Math.min(100, v || 0) + '%' }} /></div>;

  return (
    <>
      <div className="flex flex-wrap items-center gap-3">
        <select value={p} onChange={(e) => setP(Number(e.target.value))} className={inputCls + ' !w-auto'} aria-label={a.period[p]}>{a.period.map((l, i) => <option key={i} value={i}>{l}</option>)}</select>
        <span className="text-xs text-slate-500">{a.convNote}</span>
      </div>
      {loading && !data ? <div className="grid gap-3 sm:grid-cols-4">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-20" />)}</div>
        : error && !data ? <Card><LoadError t={t} onRetry={reload} /></Card>
        : !data?.totals.leads ? <Card><Empty icon={TrendingUp} title={a.noData} help={a.noLeadsHelp} /></Card>
        : (
          <>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
              <Card className="p-4"><div className="text-xs font-medium text-slate-500">{a.rLeads}</div><div className="text-2xl font-semibold">{data.totals.leads}</div></Card>
              <Card className="p-4"><div className="text-xs font-medium text-slate-500">{a.rEnrolled}</div><div className="text-2xl font-semibold">{data.totals.enrolled}</div></Card>
              <Card className="p-4"><div className="text-xs font-medium text-slate-500">{a.rConv}</div><div className="text-2xl font-semibold">{pct(data.totals.conversion_pct)}</div></Card>
              <Card className="p-4"><div className="text-xs font-medium text-slate-500">{a.open}</div><div className="text-2xl font-semibold">{data.totals.open}</div></Card>
              <Card className="p-4"><div className="text-xs font-medium text-slate-500">{a.rDays}</div><div className="text-2xl font-semibold">{data.totals.avg_days_to_enrol ?? '—'}</div></Card>
            </div>
            <Card className="p-5">
              <h2 className="text-base font-semibold">{a.bySource}</h2>
              <ul className="mt-4 space-y-4">
                {data.by_source.map((s) => (
                  <li key={s.source}>
                    <div className="mb-1 flex items-baseline justify-between gap-3 text-sm"><span className="font-medium">{a.sources[s.source]}</span><span className="text-slate-500">{s.leads} {a.rLeads.toLowerCase()} · {s.enrolled} {a.rEnrolled.toLowerCase()} · <b className="text-ink">{pct(s.conversion_pct)}</b></span></div>
                    {bar(s.conversion_pct)}
                  </li>
                ))}
              </ul>
            </Card>
            <Card>
              <div className="border-b border-line p-5"><h2 className="text-base font-semibold">{a.byCampaign}</h2>{!data.money_visible && <p className="mt-1 text-xs text-slate-500">{a.moneyHidden}</p>}</div>
              {!data.by_campaign.length ? <Empty title={a.noCampaigns} help={a.noCampaignsHelp} /> : (
                <div className="overflow-x-auto"><table className="w-full text-sm">
                  <thead className="border-b border-line text-xs text-slate-500"><tr>{[a.cName, a.budget, a.spent, a.leadsCol, a.enrolledCol, a.costLead, a.costEnrolled].map((h) => <th key={h} className="px-4 py-2.5 text-start font-medium">{h}</th>)}</tr></thead>
                  <tbody className="divide-y divide-line">{data.by_campaign.map((c) => (
                    <tr key={c.id}><td className="px-4 py-3 font-medium">{c.name}<div className="text-xs font-normal text-slate-500">{a.channels[c.channel]}</div></td>
                      <td className="px-4 py-3">{fmt(c.budget_planned)}</td><td className="px-4 py-3">{c.spent != null ? fmt(c.spent) : '—'}</td>
                      <td className="px-4 py-3">{c.leads}</td><td className="px-4 py-3">{c.enrolled}</td>
                      <td className="px-4 py-3">{c.cost_per_lead != null ? fmt(c.cost_per_lead) : '—'}</td><td className="px-4 py-3">{c.cost_per_enrolled != null ? fmt(c.cost_per_enrolled) : '—'}</td></tr>
                  ))}</tbody></table></div>
              )}
            </Card>
          </>
        )}
    </>
  );
}
