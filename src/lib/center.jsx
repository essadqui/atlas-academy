import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { getCenterProfile } from '../lib/db';
import { useLang } from './lang';

const Ctx = createContext({ name: '', city: '', refresh: () => {} });

/** Center name + city, editable in Settings. Falls back to the translated defaults. */
export function CenterProvider({ children }) {
  const { t } = useLang();
  const [profile, setProfile] = useState(null);
  const refresh = useCallback(() => { getCenterProfile().then(setProfile).catch(() => {}); }, []);
  useEffect(() => { refresh(); }, [refresh]);
  const value = useMemo(() => ({ name: profile?.name || t.center, city: profile?.city || t.city, refresh }), [profile, t, refresh]);
  useEffect(() => { document.title = value.name; }, [value.name]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useCenter = () => useContext(Ctx);
