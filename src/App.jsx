import { RouterProvider, useRouter } from './lib/router';
import Classes from './components/Classes';
import Teachers from './components/Teachers';
import Reports from './components/Reports';
import Settings from './components/Settings';

const NAV = [
  { label: 'Dashboard', to: '/' },
  { label: 'Students', to: '/students' },
  { label: 'Classes', to: '/classes' },
  { label: 'Teachers', to: '/teachers' },
  { label: 'Payments', to: '/payments' },
  { label: 'Reports', to: '/reports' },
  { label: 'Settings', to: '/settings' },
];

function Shell() {
  const { path, navigate } = useRouter();

  function renderPage() {
    switch (path) {
      case '/classes':
        return <Classes />;
      case '/teachers':
        return <Teachers />;
      case '/reports':
        return <Reports />;
      case '/settings':
        return <Settings />;
      default:
        return (
          <div className="p-6 max-w-5xl mx-auto space-y-3">
            <h1 className="text-2xl font-bold text-ink">Atlas Academy</h1>
            <p className="text-sm text-slate-600">
              Use the navigation bar to open Classes, Teachers, Reports, or Settings. Merge this router/shell with your existing Dashboard, Students, and Payments views if you already have them.
            </p>
          </div>
        );
    }
  }

  return (
    <div className="min-h-screen bg-canvas text-ink flex flex-col md:flex-row">
      <aside className="w-full md:w-60 border-b md:border-b-0 md:border-r border-line bg-white p-4 space-y-1">
        <p className="px-3 py-2 text-xs font-semibold uppercase tracking-wider text-slate-400">Atlas Academy</p>
        {NAV.map((item) => (
          <button
            type="button"
            key={item.to}
            onClick={() => navigate(item.to)}
            className={`w-full text-left rounded-lg px-3 py-2 text-sm font-medium ${
              path === item.to ? 'bg-brand text-white' : 'text-slate-700 hover:bg-slate-100'
            }`}
          >
            {item.label}
          </button>
        ))}
      </aside>
      <main className="flex-1">{renderPage()}</main>
    </div>
  );
}

export default function App() {
  return (
    <RouterProvider>
      <Shell />
    </RouterProvider>
  );
}
