import { useMemo, useState } from 'react';
import { Users, Wallet, Clock, DoorOpen, Download, Search, ArrowUpRight, UserPlus, AlertTriangle, RefreshCw } from 'lucide-react';
import { Card, Badge, StatusBadge, Skeleton } from './ui';
import RevenueChart from './RevenueChart';
import StudentModal from './StudentModal';
import AddStudentModal from './AddStudentModal';
import { useLive } from '../lib/useLive';
import { dashboardData } from '../lib/db';
import { computeMetrics } from '../lib/metrics';
import { useToast } from '../lib/toast';
import { useLang } from '../lib/lang';

const TABLES = ['students', 'payments', 'timetable_sessions'];

function DashboardSkeleton() {
  return (
    <>
      <div className="flex items-end justify-between"><div className="space-y-2"><Skeleton className="h-7 w-56" /><Skeleton className="h-4 w-72" /></div><Skeleton className="h-9 w-36" /></div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <Card key={i} className="space-y-4 p-5"><Skeleton className="h-4 w-32" /><Skeleton className="h-8 w-40" /><Skeleton className="h-5 w-24" /></Card>)}
      </div>
      <Card className="p-6"><Skeleton className="h-5 w-56" /><Skeleton className="mt-6 h-64 w-full" /></Card>
      <Card className="space-y-3 p-6">{[0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-10 w-full" />)}</Card>
    </>
  );
}

export default function Dashboard() {
  const { t, num, fmt } = useLang();
  const toast = useToast();
  const { data, loading, error, reload } = useLive(dashboardData, TABLES);
  const [q, setQ] = useState('');
  const [selId, setSelId] = useState(null);
  const [adding, setAdding] = useState(false);
  const metrics = useMemo(() => (data ? computeMetrics(data) : null), [data]);

  if (loading && !data) return <DashboardSkeleton />;
  if (error && !data) {
    return (
      <Card className="mx-auto max-w-md p-8 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-rose-50 text-rose-600"><AlertTriangle size={22} /></div>
        <p className="mt-4 font-medium">{t.msg.loadError}</p>
        <button onClick={reload} className="mt-4 inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-indigo-600"><RefreshCw size={15} />{t.msg.retry}</button>
      </Card>
    );
  }

  const { kpis, chart } = metrics;
  const cards = [
    { Icon: Users, value: num.format(kpis.students.value), g: kpis.students.growth, good: kpis.students.growth >= 0 },
    { Icon: Wallet, value: fmt(kpis.revenue.value), g: kpis.revenue.growth, good: kpis.revenue.growth >= 0 },
    { Icon: Clock, value: fmt(kpis.pending.value), g: kpis.pending.growth, good: kpis.pending.growth <= 0 },
    { Icon: DoorOpen, value: Math.round(kpis.occupancy.value) + '%', g: kpis.occupancy.growth, good: kpis.occupancy.growth >= 0 }
  ];
  const recent = data.students.slice(0, 12);
  const list = recent.filter((s) => (s.full_name + ' ' + s.track).toLowerCase().includes(q.toLowerCase()));
  const dfmt = new Intl.DateTimeFormat(t.locale, { day: 'numeric', month: 'short' });
  const selected = data.students.find((s) => s.id === selId) || null;

  const exportCsv = () => {
    const rows = [['Name', 'Phone', 'Track', 'Payment status', 'Tuition (MAD)', 'Paid (MAD)', 'Registered']];
    data.students.forEach((s) => rows.push([s.full_name, s.phone, s.track, s.payment_status, s.tuition_fee, s.paid, s.registered_at.slice(0, 10)]));
    const csv = rows.map((r) => r.map((v) => '"' + String(v).replace(/"/g, '""') + '"').join(',')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8' }));
    a.download = 'atlas-students.csv';
    a.click();
    URL.revokeObjectURL(a.href);
    toast.success(t.msg.exported);
  };

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{t.title}</h1>
          <p className="mt-1 text-sm text-slate-500">{t.sub}</p>
        </div>
        <div className="flex gap-2">
          <button onClick={exportCsv} className="inline-flex items-center gap-2 rounded-lg border border-line bg-white px-4 py-2 text-sm font-medium transition-colors hover:bg-slate-50"><Download size={16} />{t.export}</button>
          <button onClick={() => setAdding(true)} className="inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white shadow-sm shadow-brand/30 transition-all hover:-translate-y-px hover:bg-indigo-600 hover:shadow-md"><UserPlus size={16} />{t.st.addStudent}</button>
        </div>
      </div>

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map((k, i) => (
          <Card key={i} className="group p-5 transition-all duration-200 hover:-translate-y-0.5 hover:border-indigo-200 hover:shadow-lg hover:shadow-indigo-500/5">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium text-slate-500">{t.kpi[i]}</span>
              <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-50 text-brand transition-colors group-hover:bg-brand group-hover:text-white"><k.Icon size={18} /></span>
            </div>
            <div className="mt-3 text-2xl font-semibold tracking-tight">{k.value}</div>
            <div className="mt-2 flex items-center gap-2 text-xs text-slate-500"><Badge value={k.g} good={k.good} />{t.vs}</div>
          </Card>
        ))}
      </section>

      <RevenueChart t={t} fmt={fmt} data={chart} />

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-5 sm:px-6">
          <div>
            <h2 className="text-base font-semibold">{t.recent}</h2>
            <p className="mt-0.5 text-sm text-slate-500">{t.recentSub}</p>
          </div>
          <div className="relative w-full sm:w-64">
            <Search size={15} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={t.filter} className="w-full rounded-lg border border-line bg-canvas py-2 ps-9 pe-3 text-sm outline-none transition-all placeholder:text-slate-400 focus:border-brand focus:bg-white focus:ring-4 focus:ring-brand/10" />
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="bg-canvas text-xs font-medium uppercase tracking-wide text-slate-500">
                {t.cols.map((c, i) => <th key={i} className={'px-5 py-3 text-start font-medium sm:px-6 ' + (i === 3 ? 'text-end' : '')}>{c}</th>)}
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {list.map((s) => (
                <tr key={s.id} className="transition-colors hover:bg-slate-50/70">
                  <td className="px-5 py-3.5 sm:px-6">
                    <div className="flex items-center gap-3">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-xs font-semibold text-brand">{s.full_name.split(' ').map((p) => p[0]).slice(0, 2).join('')}</div>
                      <div>
                        <div className="font-medium">{s.full_name}</div>
                        <div className="text-xs text-slate-500">{dfmt.format(new Date(s.registered_at))}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-5 py-3.5 text-slate-600 sm:px-6"><span className="rounded-md border border-line bg-white px-2 py-1 text-xs font-medium">{s.track}</span></td>
                  <td className="px-5 py-3.5 sm:px-6"><StatusBadge s={s.payment_status} label={t.status[s.payment_status]} /></td>
                  <td className="px-5 py-3.5 text-end sm:px-6">
                    <button onClick={() => setSelId(s.id)} className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-white px-3 py-1.5 text-xs font-medium text-ink transition-all hover:border-brand hover:text-brand hover:shadow-sm">{t.view}<ArrowUpRight size={14} className="rtl:-scale-x-100" /></button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {list.length === 0 && <div className="p-10 text-center text-sm text-slate-500">{recent.length === 0 ? t.st.noStudents : t.noRes}</div>}
        </div>
      </Card>

      {selected && <StudentModal student={selected} onClose={() => setSelId(null)} onChanged={reload} />}
      {adding && <AddStudentModal onClose={() => setAdding(false)} onSaved={reload} />}
    </>
  );
}
