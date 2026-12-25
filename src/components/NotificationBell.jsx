import { useEffect, useRef, useState } from 'react';
import { Bell, Inbox } from 'lucide-react';
import { useLive } from '../lib/useLive';
import { pendingSubmissions } from '../lib/db';
import { useLang } from '../lib/lang';

const TABLES = ['exercise_submissions', 'exercise_deliveries', 'exercises'];

/** Bell with a counter: student answers waiting for a grade (teachers see their own courses, office staff see all) */
export default function NotificationBell({ go }) {
  const { t } = useLang();
  const x = t.ex;
  const { data } = useLive(pendingSubmissions, TABLES);
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const items = data || [];
  const n = items.length;

  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    const esc = (e) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);

  const fmt = new Intl.DateTimeFormat(t.locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  return (
    <div className="relative" ref={ref}>
      <button onClick={() => setOpen((v) => !v)} className="relative rounded-lg border border-line p-2 text-slate-600 transition-colors hover:bg-slate-50" aria-label={x.bellTitle + (n ? ' (' + n + ')' : '')} aria-expanded={open}>
        <Bell size={18} />
        {n > 0 && <span className="absolute -end-1.5 -top-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-brand px-1 text-[10px] font-bold text-white ring-2 ring-white">{n > 9 ? '9+' : n}</span>}
      </button>
      {open && (
        <div className="pop absolute end-0 top-full z-30 mt-2 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-xl border border-line bg-white shadow-xl">
          <div className="border-b border-line px-4 py-3 text-sm font-semibold">{x.bellTitle}</div>
          {n === 0 ? (
            <p className="flex items-center gap-2 px-4 py-6 text-sm text-slate-500"><Inbox size={16} />{x.bellEmpty}</p>
          ) : (
            <ul className="max-h-80 divide-y divide-line overflow-y-auto">
              {items.map((it) => (
                <li key={it.delivery_id}>
                  <button onClick={() => { setOpen(false); go('/exercises'); }} className="block w-full px-4 py-3 text-start transition-colors hover:bg-slate-50">
                    <div className="text-sm font-medium">{it.student_name}</div>
                    <div className="mt-0.5 text-xs text-slate-500">{it.course_title} · {x.bellItem} {fmt.format(new Date(it.submitted_at))}</div>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
