import { useMemo, useState } from 'react';
import { Download, AlertTriangle, RefreshCw, Wallet, UserPlus, Percent, DoorOpen } from 'lucide-react';
import { Card, Skeleton, Select, StatusBadge } from './ui';
import RevenueChart from './RevenueChart';
import { useLive } from '../lib/useLive';
import { reportsData } from '../lib/db';
import { computeReports } from '../lib/reports';
import { TRACKS, trackOf, trackLabel } from '../timetableData';
import { useToast } from '../lib/toast';
import { useLang } from '../lib/lang';

const TABLES = ['students', 'payments', 'timetable_sessions'];
const PERIODS = [3, 6, 12];
const SEGMENT = { Paid: 'bg-emerald-500', Partial: 'bg-amber-500', Pending: 'bg-slate-400', Overdue: 'bg-rose-500' };

function HBar({ label, right, pct, bar }) {
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between gap-3 text-sm"><span className="font-medium">{label}</span><span className="text-slate-500">{right}</span></div>
      <div className="h-2.5 overflow-hidden rounded-full bg-slate-100"><div className={'h-full rounded-full transition-all duration-700 ' + bar} style={{ width: Math.max(2, Math.min(100, pct)) + '%' }}></div></div>
    </div>
  );
}

const nameOf = (t, key) => (TRACKS.some((x) => x.key === key) ? trackLabel(t, key) : key);
const barOf = (key) => (TRACKS.some((x) => x.key === key) ? trackOf(key).bar : 'bg-slate-400');

export default function Reports() {
  const { t, fmt, num } = useLang();
  const toast = useToast();
  const r = t.rep;
  const { data, loading, error, reload } = useLive(reportsData, TABLES);
  const [n, setN] = useState(6);
  const rep = useMemo(() => (data ? computeReports(data, n) : null), [data, n]);
  const dfmt = new Intl.DateTimeFormat(t.locale, { day: 'numeric', month: 'short' });
  const monthFmt = new Intl.DateTimeFormat(t.locale, { month: 'short' });

  if (error && !data) {
    return (
      <Card className="mx-auto max-w-md p-8 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-rose-50 text-rose-600"><AlertTriangle size={22} /></div>
        <p className="mt-4 font-medium">{t.msg.loadError}</p>
        <button onClick={reload} className="mt-4 inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-indigo-600"><RefreshCw size={15} />{t.msg.retry}</button>
      </Card>
    );
  }

  const exportCsv = () => {
    const rows = [['Month', 'Collected (MAD)', 'Expected (MAD)', 'New students']];
    rep.months.forEach((d, i) => rows.push([d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'), rep.revenue[i], rep.expected[i], rep.registrations[i]]));
    const csv = rows.map((x) => x.map((v) => '"' + String(v).replace(/"/g, '""') + '"').join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
    a.download = 'atlas-report.csv';
    a.click();
    URL.revokeObjectURL(a.href);
    toast.success(t.msg.exported);
  };

  const cards = rep && [
    { Icon: Wallet, label: r.collected, value: fmt(rep.collected) },
    { Icon: UserPlus, label: r.newStudents, value: num.format(rep.newStudents) },
    { Icon: Percent, label: r.collectionRate, value: rep.rate === null ? '—' : Math.round(rep.rate) + '%' },
    { Icon: DoorOpen, label: r.avgOcc, value: Math.round(rep.occupancyPct) + '%' }
  ];
  const maxReg = rep ? Math.max(1, ...rep.registrations) : 1;
  const totalStatus = rep ? Math.max(1, rep.activeCount) : 1;
  const revTotal = rep ? Math.max(1, rep.collected) : 1;
  const maxLang = rep && rep.byLanguage.length ? rep.byLanguage[0].amount : 1;

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><h1 className="text-2xl font-semibold tracking-tight">{r.title}</h1><p className="mt-1 text-sm text-slate-500">{r.sub}</p></div>
        <div className="flex items-end gap-2">
          <Select className="w-44" label={r.periodL} value={n} onChange={(v) => setN(Number(v))}>{PERIODS.map((p, i) => <option key={p} value={p}>{r.periods[i]}</option>)}</Select>
          <button onClick={exportCsv} disabled={!rep} className="inline-flex items-center gap-2 rounded-lg border border-line bg-white px-4 py-2 text-sm font-medium transition-colors hover:bg-slate-50 disabled:opacity-50"><Download size={16} />{t.export}</button>
        </div>
      </div>

      {!rep ? (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">{[0, 1, 2, 3].map((i) => <Card key={i} className="space-y-4 p-5"><Skeleton className="h-4 w-28" /><Skeleton className="h-8 w-36" /></Card>)}</div>
          <Card className="p-6"><Skeleton className="h-5 w-56" /><Skeleton className="mt-6 h-64 w-full" /></Card>
          <div className="grid gap-6 lg:grid-cols-2">{[0, 1].map((i) => <Card key={i} className="space-y-4 p-6"><Skeleton className="h-5 w-40" /><Skeleton className="h-24 w-full" /></Card>)}</div>
        </>
      ) : (
        <>
          <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            {cards.map((c, i) => (
              <Card key={i} className="p-5">
                <div className="flex items-center justify-between"><span className="text-sm font-medium text-slate-500">{c.label}</span><span className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-50 text-brand"><c.Icon size={18} /></span></div>
                <div className="mt-3 text-2xl font-semibold tracking-tight">{c.value}</div>
              </Card>
            ))}
          </section>

          <RevenueChart key={n} t={t} fmt={fmt} data={{ months: rep.months, revenue: rep.revenue, expected: rep.expected }} title={r.trendTitle} subtitle={r.periods[PERIODS.indexOf(n)] + ' · ' + t.mad} />

          <div className="grid gap-6 lg:grid-cols-2">
            <Card className="p-5 sm:p-6">
              <h2 className="text-base font-semibold">{r.byLang}</h2>
              <div className="mt-5 space-y-4">
                {rep.byLanguage.length === 0 && <p className="text-sm text-slate-500">{r.noData}</p>}
                {rep.byLanguage.map((x) => <HBar key={x.key} label={nameOf(t, x.key)} right={fmt(x.amount) + ' · ' + Math.round((x.amount / revTotal) * 100) + '% ' + r.ofRevenue} pct={(x.amount / maxLang) * 100} bar={barOf(x.key)} />)}
              </div>
            </Card>

            <Card className="p-5 sm:p-6">
              <h2 className="text-base font-semibold">{r.occByTrack}</h2>
              <div className="mt-5 space-y-4">
                {rep.occupancy.length === 0 && <p className="text-sm text-slate-500">{r.noData}</p>}
                {rep.occupancy.map((x) => <HBar key={x.key} label={nameOf(t, x.key)} right={x.enrolled + '/' + x.cap + ' ' + t.tt.seats + ' · ' + Math.round(x.pct) + '%'} pct={x.pct} bar={barOf(x.key)} />)}
              </div>
            </Card>

            <Card className="p-5 sm:p-6">
              <h2 className="text-base font-semibold">{r.registrations}</h2>
              <div className="mt-5 flex h-36 items-end gap-2" dir="ltr">
                {rep.registrations.map((v, i) => (
                  <div key={i} className="flex h-full flex-1 flex-col items-center justify-end gap-1.5">
                    <span className="text-xs font-semibold text-slate-600">{v}</span>
                    <div className="bar w-full max-w-[28px] rounded-t-md bg-brand/80" style={{ height: Math.max(3, (v / maxReg) * 100) + '%' }}></div>
                    <span className="text-[11px] text-slate-500">{monthFmt.format(rep.months[i])}</span>
                  </div>
                ))}
              </div>
            </Card>

            <Card className="p-5 sm:p-6">
              <h2 className="text-base font-semibold">{r.payStatus}</h2>
              <div className="mt-5 flex h-3 overflow-hidden rounded-full bg-slate-100">
                {Object.keys(SEGMENT).map((k) => rep.statusCounts[k] > 0 && <div key={k} className={SEGMENT[k]} style={{ width: (rep.statusCounts[k] / totalStatus) * 100 + '%' }} title={t.status[k]}></div>)}
              </div>
              <div className="mt-4 grid grid-cols-2 gap-3">
                {Object.keys(SEGMENT).map((k) => (
                  <div key={k} className="flex items-center justify-between rounded-lg border border-line px-3 py-2 text-sm">
                    <span className="flex items-center gap-2"><span className={'h-2.5 w-2.5 rounded-full ' + SEGMENT[k]}></span>{t.status[k]}</span>
                    <b>{rep.statusCounts[k]}</b>
                  </div>
                ))}
              </div>
            </Card>
          </div>

          <Card>
            <div className="border-b border-line px-5 py-4 sm:px-6"><h2 className="text-base font-semibold">{r.topOwed}</h2></div>
            {rep.debtors.length === 0 ? <p className="p-8 text-center text-sm text-slate-500">{r.noOwed}</p> : (
              <div className="overflow-x-auto">
                <table className="w-full min-w-[620px] text-sm">
                  <tbody className="divide-y divide-line">
                    {rep.debtors.map((s) => (
                      <tr key={s.id} className="transition-colors hover:bg-slate-50/70">
                        <td className="px-5 py-3 sm:px-6"><div className="font-medium">{s.full_name}</div><div className="text-xs text-slate-500" dir="ltr">{s.phone}</div></td>
                        <td className="px-5 py-3 text-slate-600 sm:px-6">{s.track}</td>
                        <td className="px-5 py-3 text-slate-500 sm:px-6">{s.due_date ? r.due + ' ' + dfmt.format(new Date(s.due_date + 'T00:00:00')) : '—'}</td>
                        <td className="px-5 py-3 sm:px-6"><StatusBadge s={s.payment_status} label={t.status[s.payment_status]} /></td>
                        <td className="px-5 py-3 text-end font-semibold text-rose-600 sm:px-6">{fmt(s.balance)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}
    </>
  );
}
