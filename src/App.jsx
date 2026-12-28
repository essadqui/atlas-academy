import { Loader } from 'lucide-react';
import { LangProvider } from './lib/lang';
import { ToastProvider } from './lib/toast';
import { AuthProvider, useAuth } from './lib/auth';
import { CenterProvider } from './lib/center';
import { useRoute, STUDENT_PAGE } from './lib/router';
import AdminShell from './components/AdminShell';
import PublicShell from './components/PublicShell';
import Login from './components/Login';
import Dashboard from './components/Dashboard';
import Timetable from './components/Timetable';
import Students from './components/Students';
import Payments from './components/Payments';
import Reports from './components/Reports';
import Classes from './components/Classes';
import Teachers from './components/Teachers';
import Settings from './components/Settings';
import Exercises from './components/Exercises';
import Attendance from './components/Attendance';
import Lessons from './components/Lessons';
import Exams from './components/Exams';
import Assistant from './components/Assistant';
import Marketing from './components/Marketing';
import TestBuilder from './components/TestBuilder';
import StudentProgress from './components/StudentProgress';
import StudentPortal from './components/StudentPortal';
import Management from './components/Management';
import ExercisePage from './components/ExercisePage';
import PlacementTest from './components/PlacementTest';
import { useLang } from './lib/lang';

function Splash() {
  const { t } = useLang();
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-3 font-sans text-slate-500">
      <Loader size={22} className="animate-spin text-brand" />
      <span className="text-sm">{t.auth.checking}</span>
    </div>
  );
}

function Routes() {
  const { isStaff, isTeacher, loading } = useAuth();
  const [path, go] = useRoute();

  // Public: a student's private exercise link (/e/<token>) – no login
  if (path.startsWith('/e/')) return <PublicShell go={go} hideNote><ExercisePage token={path.slice(3)} /></PublicShell>;

  // Public: a student signs in with phone + WhatsApp code to see their own progress
  if (path === '/me') return <PublicShell go={go} hideNote><StudentPortal /></PublicShell>;

  // Public: the placement test is reachable by anyone (staff see it inside the admin layout)
  if (path === '/test') {
    return isStaff && !isTeacher ? (
      <AdminShell path={path} go={go}><PlacementTest staff goDashboard={() => go('/')} /></AdminShell>
    ) : (
      <PublicShell go={go}><PlacementTest /></PublicShell>
    );
  }

  // Private: dashboard + timetable (and all financial KPIs) require a staff session
  if (loading) return <Splash />;
  if (!isStaff) return <Login go={go} />;
  if (isTeacher) {   // teachers only get their exercises, attendance and the assistant
    if (STUDENT_PAGE.test(path)) return <AdminShell path="/attendance" go={go}><StudentProgress id={path.slice(9)} /></AdminShell>;
    const tp = ['/attendance', '/lessons', '/exams', '/assistant', '/test-builder'].includes(path) ? path : '/exercises';
    return <AdminShell path={tp} go={go}>{tp === '/test-builder' ? <TestBuilder /> : tp === '/attendance' ? <Attendance /> : tp === '/lessons' ? <Lessons go={go} /> : tp === '/exams' ? <Exams /> : tp === '/assistant' ? <Assistant go={go} /> : <Exercises />}</AdminShell>;
  }
  return (
    <AdminShell path={STUDENT_PAGE.test(path) ? '/students' : path} go={go}>
      {STUDENT_PAGE.test(path) ? <StudentProgress id={path.slice(9)} /> : path === '/test-builder' ? <TestBuilder /> : path === '/marketing' ? <Marketing /> : path === '/management' ? <Management /> : path === '/attendance' ? <Attendance /> : path === '/lessons' ? <Lessons go={go} /> : path === '/exams' ? <Exams /> : path === '/assistant' ? <Assistant go={go} /> : path === '/timetable' ? <Timetable /> : path === '/students' ? <Students /> : path === '/payments' ? <Payments /> : path === '/reports' ? <Reports /> : path === '/classes' ? <Classes /> : path === '/teachers' ? <Teachers /> : path === '/settings' ? <Settings /> : path === '/exercises' ? <Exercises /> : <Dashboard />}
    </AdminShell>
  );
}

export default function App() {
  return (
    <LangProvider>
      <ToastProvider>
        <AuthProvider>
          <CenterProvider>
            <Routes />
          </CenterProvider>
        </AuthProvider>
      </ToastProvider>
    </LangProvider>
  );
}
