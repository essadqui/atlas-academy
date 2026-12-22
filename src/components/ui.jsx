import { TrendingUp, TrendingDown } from 'lucide-react';
import { STATUS_STYLE, DOT } from '../data';

export function Card({ className = '', children }) {
  return <div className={'rounded-xl border border-line bg-white ' + className}>{children}</div>;
}

export function Badge({ value, good = true }) {
  const up = value >= 0;
  const cls = good ? 'bg-emerald-50 text-emerald-700 ring-emerald-600/20' : 'bg-rose-50 text-rose-700 ring-rose-600/20';
  const Arrow = up ? TrendingUp : TrendingDown;
  return (
    <span className={'inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ring-inset ' + cls}>
      <Arrow size={12} />
      {Math.abs(value).toFixed(1)}%
    </span>
  );
}

export function StatusBadge({ s, label }) {
  return (
    <span className={'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset ' + STATUS_STYLE[s]}>
      <span className={'h-1.5 w-1.5 rounded-full ' + DOT[s]}></span>
      {label}
    </span>
  );
}

export function Select({ label, value, onChange, children, className = '' }) {
  return (
    <label className={'block ' + className}>
      <span className="mb-1 block text-xs font-medium text-slate-500">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="w-full rounded-lg border border-line bg-white px-3 py-2 text-sm outline-none transition-all hover:border-slate-300 focus:border-brand focus:ring-4 focus:ring-brand/10"
      >
        {children}
      </select>
    </label>
  );
}

export function Skeleton({ className = '' }) {
  return <div className={'animate-pulse rounded-md bg-slate-200/70 ' + className}></div>;
}
