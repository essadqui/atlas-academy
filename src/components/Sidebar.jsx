import { LayoutDashboard, Sparkles, FileQuestion, CalendarDays, GraduationCap, School, ClipboardList, ClipboardCheck, BookOpen, Award, Bot, CreditCard, Users, BarChart3, Megaphone, Briefcase, Settings, X, LogOut } from 'lucide-react';
import CenterLogo from './CenterLogo';
import { useLang } from '../lib/lang';
import { useAuth } from '../lib/auth';
import { useCenter } from '../lib/center';

const ICONS = [LayoutDashboard, Sparkles, FileQuestion, CalendarDays, GraduationCap, School, ClipboardList, ClipboardCheck, BookOpen, Award, CreditCard, Users, BarChart3, Megaphone, Briefcase, Bot, Settings];
const ROUTES = ['/', '/test', '/test-builder', '/timetable', '/students', '/classes', '/exercises', '/attendance', '/lessons', '/exams', '/payments', '/teachers', '/reports', '/marketing', '/management', '/assistant', '/settings'];

export default function Sidebar({ open, onClose, path, go }) {
  const { t } = useLang();
  const { user, role, isTeacher, signOut } = useAuth();
  const center = useCenter();
  const cur = ROUTES.indexOf(path);
  const initials = (user?.email || 'SA').slice(0, 2).toUpperCase();
  return (
    <>
      <div
        onClick={onClose}
        className={'fixed inset-0 z-30 bg-ink/30 backdrop-blur-[2px] transition-opacity lg:hidden ' + (open ? 'opacity-100' : 'pointer-events-none opacity-0')}
      ></div>
      <aside
        className={'fixed inset-y-0 start-0 z-40 flex w-64 flex-col border-e border-line bg-white transition-transform duration-300 lg:translate-x-0 lg:rtl:translate-x-0 ' + (open ? 'translate-x-0 rtl:translate-x-0' : '-translate-x-full rtl:translate-x-full')}
      >
        <div className="flex h-16 items-center gap-3 border-b border-line px-5">
          <CenterLogo />
          <div className="leading-tight">
            <div className="text-sm font-semibold">{center.name}</div>
            <div className="text-xs text-slate-500">{center.city}</div>
          </div>
          <button onClick={onClose} className="ms-auto rounded-md p-1.5 text-slate-500 hover:bg-slate-100 lg:hidden" aria-label={t.close}><X size={18} /></button>
        </div>
        <nav className="flex-1 space-y-1 overflow-y-auto p-3">
          {t.nav.map((label, i) => {
            const NavIcon = ICONS[i];
            const live = Boolean(ROUTES[i]);
            if (isTeacher && !['/exercises', '/attendance', '/lessons', '/exams', '/assistant', '/test-builder'].includes(ROUTES[i])) return null;
            return (
              <a
                key={i}
                href={live ? ROUTES[i] : '#'}
                onClick={(e) => { e.preventDefault(); if (live) { go(ROUTES[i]); onClose(); } }}
                className={'group flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors ' + (i === cur ? 'bg-indigo-50 text-brand' : 'text-slate-600 hover:bg-slate-50 hover:text-ink')}
              >
                <NavIcon size={18} className={i === cur ? '' : 'text-slate-400 transition-colors group-hover:text-ink'} />
                {label}
              </a>
            );
          })}
        </nav>
        <div className="m-3 rounded-xl border border-line bg-canvas p-3">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-indigo-500 to-violet-500 text-sm font-semibold text-white">{initials}</div>
            <div className="min-w-0 flex-1 leading-tight">
              <div className="truncate text-sm font-semibold" dir="ltr">{user?.email}</div>
              <div className="text-xs capitalize text-slate-500">{role || t.admin}</div>
            </div>
            <button onClick={signOut} title={t.auth.signOut} aria-label={t.auth.signOut} className="rounded-lg p-2 text-slate-500 transition-colors hover:bg-white hover:text-rose-600">
              <LogOut size={16} className="rtl:-scale-x-100" />
            </button>
          </div>
        </div>
      </aside>
    </>
  );
}
