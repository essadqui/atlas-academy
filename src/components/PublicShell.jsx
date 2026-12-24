import { Languages, LogIn } from 'lucide-react';
import { useLang } from '../lib/lang';
import LangSwitch from './LangSwitch';
import { useCenter } from '../lib/center';

/** Layout for anonymous visitors (placement test) – no sidebar, no private data */
export default function PublicShell({ go, children, hideNote = false }) {
  const { t, lang, setLang } = useLang();
  const center = useCenter();
  return (
    <div className="min-h-screen font-sans">
      <header className="sticky top-0 z-20 flex h-16 print:hidden items-center gap-3 border-b border-line bg-white/80 px-4 backdrop-blur sm:px-8">
        <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-brand text-white shadow-sm shadow-brand/30"><Languages size={18} /></div>
        <div className="leading-tight">
          <div className="text-sm font-semibold">{center.name}</div>
          <div className="text-xs text-slate-500">{center.city}</div>
        </div>
        <div className="ms-auto flex items-center gap-2 sm:gap-3">
          <LangSwitch lang={lang} setLang={setLang} />
          <button onClick={() => go('/')} className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-white px-3 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50">
            <LogIn size={15} className="rtl:-scale-x-100" /><span className="hidden sm:inline">{t.auth.staffLogin}</span>
          </button>
        </div>
      </header>
      <main className="mx-auto max-w-5xl space-y-6 px-4 py-8 sm:px-8 sm:py-12">
        {children}
        {!hideNote && <p className="text-center text-xs text-slate-400">{t.auth.publicNote}</p>}
      </main>
    </div>
  );
}
