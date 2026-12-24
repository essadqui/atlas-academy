import { useCallback, useState } from 'react';

/** State-only router (a published page can't change its URL path) */
export function useRoute() {
  const [path, setPath] = useState('/');
  const go = useCallback((to) => { setPath(['/', '/timetable', '/test', '/students', '/payments', '/reports', '/classes', '/teachers', '/settings', '/exercises'].includes(to) || /^\/e\//.test(to) ? to : '/'); window.scrollTo(0, 0); }, []);
  return [path, go];
}
