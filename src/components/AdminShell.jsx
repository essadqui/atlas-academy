import { useState } from 'react';
import { Menu, Search, Bell } from 'lucide-react';
import { useLang } from '../lib/lang';
import Sidebar from './Sidebar';
import LangSwitch from './LangSwitch';

export default function AdminShell({ path, go, children }) {
  const { t, lang, setLang } = useLang();
  const [open, setOpen] = useState(false);
  return (
    <div className="min-h-screen font-sans">
      <Sidebar open={open} onClose={() => setOpen(false)} path={path} go={go} />
      <div className="lg:ps-64">
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-line bg-white/80 px-4 backdrop-blur sm:px-8">
          <button onClick={() => setOpen(true)} className="rounded-lg border border-line p-2 text-slate-600 transition-colors hover:bg-slate-50 lg:hidden" aria-label="Menu"><Menu size={18} /></button>
          <div className="relative hidden max-w-sm flex-1 md:block">
            <Search size={16} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input placeholder={t.search} className="w-full rounded-lg border border-line bg-canvas py-2 ps-9 pe-3 text-sm outline-none transition-all placeholder:text-slate-400 focus:border-brand focus:bg-white focus:ring-4 focus:ring-brand/10" />
          </div>
          <div className="ms-auto flex items-center gap-2 sm:gap-3">
            <LangSwitch lang={lang} setLang={setLang} />
            <button className="relative rounded-lg border border-line p-2 text-slate-600 transition-colors hover:bg-slate-50" aria-label="Notifications">
              <Bell size={18} />
              <span className="absolute end-1.5 top-1.5 h-2 w-2 rounded-full bg-brand ring-2 ring-white"></span>
            </button>
          </div>
        </header>
        <main className="mx-auto max-w-7xl space-y-6 px-4 py-6 sm:px-8 sm:py-8">{children}</main>
      </div>
    </div>
  );
}
