import { createContext, useCallback, useContext, useMemo, useState } from 'react';
import { Check, AlertTriangle, Info, X } from 'lucide-react';

const Ctx = createContext(null);
const STYLE = {
  success: ['border-emerald-200', 'bg-emerald-50 text-emerald-600', Check],
  error: ['border-rose-200', 'bg-rose-50 text-rose-600', AlertTriangle],
  info: ['border-indigo-200', 'bg-indigo-50 text-brand', Info]
};

export function ToastProvider({ children }) {
  const [items, setItems] = useState([]);
  const remove = useCallback((id) => setItems((x) => x.filter((i) => i.id !== id)), []);
  const push = useCallback((type, message) => {
    const id = Math.random().toString(36).slice(2);
    setItems((x) => [...x.slice(-3), { id, type, message }]);
    setTimeout(() => remove(id), 4500);
  }, [remove]);
  const api = useMemo(() => ({
    success: (m) => push('success', m),
    error: (m) => push('error', m),
    info: (m) => push('info', m)
  }), [push]);

  return (
    <Ctx.Provider value={api}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-0 z-[100] flex flex-col items-center gap-2 p-4 sm:items-end sm:px-6">
        {items.map((i) => {
          const [border, icon, Icon] = STYLE[i.type];
          return (
            <div key={i.id} role="status" className={'pop pointer-events-auto flex w-full max-w-sm items-start gap-3 rounded-xl border bg-white p-3.5 shadow-lg shadow-slate-900/10 ' + border}>
              <span className={'mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full ' + icon}><Icon size={14} /></span>
              <p className="flex-1 text-sm font-medium text-ink">{i.message}</p>
              <button onClick={() => remove(i.id)} className="rounded p-0.5 text-slate-400 transition-colors hover:text-ink" aria-label="Close"><X size={15} /></button>
            </div>
          );
        })}
      </div>
    </Ctx.Provider>
  );
}

export const useToast = () => useContext(Ctx);
