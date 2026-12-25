import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { getCenterProfile } from '../lib/db';
import { useLang } from './lang';

const Ctx = createContext({ name: '', city: '', logo: null, refresh: () => {} });

/** Center name + city, editable in Settings. Falls back to the translated defaults. */
export function CenterProvider({ children }) {
  const { t } = useLang();
  const [profile, setProfile] = useState(null);
  const refresh = useCallback(() => { getCenterProfile().then(setProfile).catch(() => {}); }, []);
  useEffect(() => { refresh(); }, [refresh]);
  const value = useMemo(() => ({ name: profile?.name || t.center, city: profile?.city || t.city, logo: profile?.logo || null, refresh }), [profile, t, refresh]);
  useEffect(() => { document.title = value.name; }, [value.name]);
  useEffect(() => {
    // browser-tab icon follows the logo
    try {
      let l = document.querySelector('link[rel="icon"]');
      if (!l) { l = document.createElement('link'); l.rel = 'icon'; document.head.appendChild(l); }
      if (value.logo) { l.href = value.logo; l.type = 'image/png'; }
    } catch { /* ignore */ }
  }, [value.logo]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useCenter = () => useContext(Ctx);
