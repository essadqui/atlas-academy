import { createContext, useContext, useEffect, useMemo, useState } from 'react';
import { T } from '../i18n';

const Ctx = createContext(null);

export function LangProvider({ children }) {
  const [lang, setLangState] = useState(() => {
    try { const l = localStorage.getItem('atlas-lang'); return T[l] ? l : 'en'; } catch { return 'en'; }
  });
  const t = T[lang];

  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = t.dir; // RTL mirroring for Arabic
  }, [lang, t.dir]);

  const value = useMemo(() => {
    const num = new Intl.NumberFormat(t.locale);
    return {
      lang, t, num,
      fmt: (v) => num.format(Math.round(v)) + ' ' + t.mad,
      setLang: (l) => { setLangState(l); try { localStorage.setItem('atlas-lang', l); } catch { /* ignore */ } }
    };
  }, [lang, t]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export const useLang = () => useContext(Ctx);
