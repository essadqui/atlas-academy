import { useState } from 'react';
import { Card } from './ui';

function niceStep(x) {
  const p = Math.pow(10, Math.floor(Math.log10(x)));
  const f = x / p;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * p;
}
const tickLabel = (v) => (v >= 1e6 ? v / 1e6 + 'M' : v >= 1000 ? v / 1000 + 'k' : String(v));

export default function RevenueChart({ t, fmt, data, title, subtitle }) {
  const { months, revenue, expected } = data;
  const [active, setActive] = useState(months.length - 1);
  const peak = Math.max(1, ...revenue, ...expected);
  const step = niceStep(peak / 4);
  const max = step * 4;
  const ticks = [0, 1, 2, 3, 4].map((i) => i * step);
  const label = (d) => new Intl.DateTimeFormat(t.locale, { month: 'short' }).format(d);
  const r = revenue[active];
  const e = expected[active];

  return (
    <Card className="p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">{title || t.chartTitle}</h2>
          <p className="mt-0.5 text-sm text-slate-500">{subtitle || t.chartSub}</p>
        </div>
        <div className="flex items-center gap-4 text-xs font-medium text-slate-600">
          <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-brand"></span>{t.collected}</span>
          <span className="flex items-center gap-1.5"><span className="h-2.5 w-2.5 rounded-sm bg-indigo-200"></span>{t.expected}</span>
        </div>
      </div>

      <div className="mt-6 flex gap-3" dir="ltr">
        <div className="flex h-64 flex-col-reverse justify-between pb-7 text-[11px] text-slate-400">
          {ticks.map((v) => <span key={v}>{tickLabel(v)}</span>)}
        </div>
        <div className="relative flex-1">
          <div className="absolute inset-x-0 top-0 flex h-[calc(16rem-1.75rem)] flex-col-reverse justify-between">
            {ticks.map((v) => <div key={v} className="border-t border-dashed border-line"></div>)}
          </div>
          <div className="relative flex h-64 items-end justify-between gap-2 sm:gap-4">
            {months.map((m, i) => {
              const isA = i === active;
              return (
                <button key={i} onClick={() => setActive(i)} onMouseEnter={() => setActive(i)} onFocus={() => setActive(i)} className="group relative flex h-full flex-1 flex-col items-center justify-end outline-none" aria-label={label(m)}>
                  {isA && (
                    <div className="pop absolute -top-1 z-10 w-36 -translate-y-full rounded-lg border border-line bg-white p-2.5 text-start text-xs shadow-lg shadow-slate-900/5" dir={t.dir}>
                      <div className="mb-1 font-semibold text-ink">{label(m)}</div>
                      <div className="flex justify-between text-slate-500"><span>{t.collected}</span><span className="font-semibold text-ink">{fmt(r)}</span></div>
                      <div className="flex justify-between text-slate-500"><span>{t.expected}</span><span className="font-semibold text-ink">{fmt(e)}</span></div>
                    </div>
                  )}
                  <div className="flex h-[calc(100%-1.75rem)] w-full items-end justify-center gap-1">
                    <div className={'bar w-full max-w-[22px] rounded-t-md bg-brand ' + (isA ? 'opacity-100' : 'opacity-60 group-hover:opacity-90')} style={{ height: (revenue[i] / max) * 100 + '%' }}></div>
                    <div className={'bar w-full max-w-[22px] rounded-t-md bg-indigo-200 ' + (isA ? 'opacity-100' : 'opacity-70')} style={{ height: (expected[i] / max) * 100 + '%' }}></div>
                  </div>
                  <span className={'mt-2 h-5 text-xs font-medium ' + (isA ? 'text-brand' : 'text-slate-500')}>{label(m)}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>

      <div className="mt-5 grid grid-cols-3 gap-3 border-t border-line pt-4">
        <div><div className="text-xs text-slate-500">{t.rate}</div><div className="mt-0.5 text-lg font-semibold text-brand">{e > 0 ? ((r / e) * 100).toFixed(1) + '%' : '—'}</div></div>
        <div><div className="text-xs text-slate-500">{t.collected}</div><div className="mt-0.5 text-lg font-semibold">{fmt(r)}</div></div>
        <div><div className="text-xs text-slate-500">{t.gap}</div><div className="mt-0.5 text-lg font-semibold text-rose-600">{fmt(Math.max(0, e - r))}</div></div>
      </div>
    </Card>
  );
}
