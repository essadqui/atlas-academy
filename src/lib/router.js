import { useCallback, useEffect, useState } from 'react';

const KNOWN = ['/', '/timetable', '/test', '/students', '/payments', '/reports', '/classes', '/teachers', '/settings', '/exercises', '/attendance', '/lessons', '/exams', '/assistant', '/marketing', '/management', '/test-builder'];
const STUDENT_LINK = /^\/e\/[A-Za-z0-9_-]{8,64}$/;
const read = () => {
  const p = window.location.pathname.replace(/(.)\/$/, '$1');
  return KNOWN.includes(p) || STUDENT_LINK.test(p) ? p : '/';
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
    setPath(KNOWN.includes(to) || STUDENT_LINK.test(to) ? to : '/');
    window.scrollTo(0, 0);
  }, []);
  return [path, go];
}
