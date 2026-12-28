import { useCallback, useEffect, useState } from 'react';

const KNOWN = ['/', '/timetable', '/test', '/students', '/payments', '/reports', '/classes', '/teachers', '/settings', '/exercises', '/attendance', '/lessons', '/exams', '/assistant', '/marketing', '/management', '/test-builder', '/me'];
export const STUDENT_PAGE = /^\/student\/[A-Za-z0-9-]{3,40}$/;
const ok = (to) => KNOWN.includes(to) || /^\/e\//.test(to) || STUDENT_PAGE.test(to);
let setter = null;
/** go to a page from anywhere */
export const navigate = (to) => { if (setter) setter(ok(to) ? to : '/'); window.scrollTo(0, 0); };

/** State-only router (a published page can't change its URL path) */
export function useRoute() {
  const [path, setPath] = useState('/');
  useEffect(() => { setter = setPath; return () => { if (setter === setPath) setter = null; }; }, []);
  const go = useCallback((to) => { setPath(ok(to) ? to : '/'); window.scrollTo(0, 0); }, []);
  return [path, go];
}
