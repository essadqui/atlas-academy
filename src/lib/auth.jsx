import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { supabase, isConfigured } from './supabase';

const Ctx = createContext(null);

/**
 * Auth state. A user is "staff" only if their id exists in public.staff
 * (the same allow-list that the database RLS policies use).
 */
export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [staff, setStaff] = useState(null);       // null = unknown, false = not staff, {role}
  const [loading, setLoading] = useState(isConfigured);
  const [denied, setDenied] = useState(false);

  useEffect(() => {
    if (!isConfigured) return undefined;
    let alive = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!alive) return;
      setSession(data.session);
      if (!data.session) setLoading(false);
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, s) => {
      setSession(s);
      if (!s) { setStaff(null); setLoading(false); }
    });
    return () => { alive = false; subscription.unsubscribe(); };
  }, []);

  const uid = session?.user?.id;
  useEffect(() => {
    if (!uid) return undefined;
    let alive = true;
    setLoading(true);
    supabase.from('staff').select('role,teacher_id').eq('user_id', uid).maybeSingle().then(({ data, error }) => {
      if (!alive) return;
      if (error || !data) {
        setStaff(false);
        setDenied(error ? 'error' : 'not_staff');   // 'error' = could not read public.staff (schema missing?)
        supabase.auth.signOut();          // authenticated but not allow-listed -> kick out
      } else {
        setStaff({ role: data.role, teacherId: data.teacher_id });
        setDenied(false);
      }
      setLoading(false);
    });
    return () => { alive = false; };
  }, [uid]);

  const signIn = useCallback(async (email, password) => {
    setDenied(false);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw new Error('invalid');
  }, []);
  const signOut = useCallback(() => supabase.auth.signOut(), []);

  const value = useMemo(() => ({
    configured: isConfigured, user: session?.user ?? null, isStaff: Boolean(staff), role: staff?.role ?? null, isTeacher: staff?.role === 'teacher',
    loading, denied, signIn, signOut
  }), [session, staff, loading, denied, signIn, signOut]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);
