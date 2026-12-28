import { useCallback, useEffect, useState } from 'react';

const KNOWN = ['/', '/timetable', '/test', '/students', '/payments', '/reports', '/classes', '/teachers', '/settings', '/exercises', '/attendance', '/lessons', '/exams', '/assistant', '/marketing', '/management', '/test-builder', '/me'];
const STUDENT_LINK = /^\/e\/[A-Za-z0-9_-]{8,64}$/;
export const STUDENT_PAGE = /^\/student\/[A-Za-z0-9-]{3,40}$/;
const ok = (p) => KNOWN.includes(p) || STUDENT_LINK.test(p) || STUDENT_PAGE.test(p);
/** go to a page from anywhere (no props needed) */
export const navigate = (to) => { if (to !== window.location.pathname) window.history.pushState({}, '', to); window.dispatchEvent(new PopStateEvent('popstate')); window.scrollTo(0, 0); };
const read = () => {
  const p = window.location.pathname.replace(/(.)\/$/, '$1');
  return ok(p) ? p : '/';
};

/** Tiny history-API router: returns [path, navigate] */
export function useRoute() {
  const [path, setPath] = useState(read);
  useEffect(() => {
    const on = () => setPath(read());
    window.addEventListener('popstate', on);
    return () => window.removeEventListener('popstate', on);
  }, []);
  const go = useCallback((to) => {
    if (to !== window.location.pathname) window.history.pushState({}, '', to);
    setPath(ok(to) ? to : '/');
    window.scrollTo(0, 0);
  }, []);
  return [path, go];
}
