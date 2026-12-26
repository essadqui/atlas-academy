import { X, Loader, AlertTriangle } from 'lucide-react';

export const inputCls = 'w-full rounded-lg border border-line bg-white px-3 py-2 text-sm outline-none transition-all placeholder:text-slate-400 hover:border-slate-300 focus:border-brand focus:ring-4 focus:ring-brand/10';
export const btnPrimary = 'inline-flex items-center justify-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white shadow-sm shadow-brand/30 transition-all hover:bg-indigo-600 disabled:opacity-60';
export const btnGhost = 'inline-flex items-center justify-center gap-2 rounded-lg border border-line bg-white px-3 py-2 text-sm font-medium transition-colors hover:bg-slate-50 disabled:opacity-60';

export function Field({ label, children, className = '' }) {
  return <label className={'block ' + className}><span className="mb-1 block text-xs font-medium text-slate-500">{label}</span>{children}</label>;
}

/** Bottom-sheet on phones, centred dialog on larger screens */
export function Modal({ title, onClose, onSubmit, busy, saveLabel, cancelLabel, closeLabel = 'Close', children, footerExtra, wide }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-0 backdrop-blur-sm sm:items-center sm:p-4" onClick={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); onSubmit(); }} noValidate className={'pop flex max-h-[92vh] w-full flex-col rounded-t-2xl border border-line bg-white shadow-2xl sm:rounded-2xl ' + (wide ? 'max-w-2xl' : 'max-w-lg')} onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <h3 className="text-lg font-semibold">{title}</h3>
          <button type="button" onClick={onClose} className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100" aria-label={closeLabel}><X size={18} /></button>
        </div>
        <div className="space-y-4 overflow-y-auto px-6 py-5">{children}</div>
        <div className="flex flex-wrap items-center gap-2 border-t border-line px-6 py-4">
          {footerExtra}
          <span className="flex-1" />
          <button type="button" onClick={onClose} className={btnGhost}>{cancelLabel}</button>
          <button type="submit" disabled={busy} className={btnPrimary}>{busy && <Loader size={15} className="animate-spin" />}{saveLabel}</button>
        </div>
      </form>
    </div>
  );
}

export function Tabs({ tabs, value, onChange }) {
  return (
    <div role="tablist" className="flex gap-1 overflow-x-auto border-b border-line">
      {tabs.map((label, i) => (
        <button key={i} role="tab" aria-selected={value === i} onClick={() => onChange(i)}
          className={'-mb-px shrink-0 border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ' + (value === i ? 'border-brand text-brand' : 'border-transparent text-slate-500 hover:text-ink')}>{label}</button>
      ))}
    </div>
  );
}

export function Empty({ icon: Icon, title, help, action }) {
  return (
    <div className="flex flex-col items-center px-6 py-14 text-center">
      {Icon && <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-400"><Icon size={22} /></div>}
      <div className="text-sm font-semibold">{title}</div>
      {help && <p className="mt-1 max-w-sm text-sm text-slate-500">{help}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function LoadError({ t, onRetry }) {
  return (
    <div className="flex flex-col items-center gap-3 px-6 py-12 text-center">
      <AlertTriangle className="text-rose-500" size={22} />
      <div className="text-sm font-medium">{t.msg.loadError}</div>
      <button onClick={onRetry} className={btnGhost}>{t.msg.retry}</button>
    </div>
  );
}

export const todayStr = () => new Date().toISOString().slice(0, 10);
export const monthStr = (d = new Date()) => d.toISOString().slice(0, 7);
export const lastDay = (ym) => { const [y, m] = ym.split('-').map(Number); return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10); };
/** a database message -> a short key the pages understand */
export const dbMsg = (e) => String(e?.message || '');
export const isDenied = (e) => /row-level|permission denied|forbidden/i.test(dbMsg(e));
export const isMissing = (e) => ['42P01', 'PGRST205', '42883', 'PGRST202'].includes(e?.code) || /does not exist|schema cache|Could not find/i.test(dbMsg(e));
