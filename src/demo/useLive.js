import { useCallback, useEffect, useState } from 'react';
import { subscribe } from './db';

export function useLive(loader) {
  const [state, setState] = useState({ data: null, loading: true, error: null });
  const load = useCallback(async (silent) => {
    if (!silent) setState((s) => ({ ...s, loading: true, error: null }));
    try { setState({ data: await loader(), loading: false, error: null }); } catch (error) { setState((s) => ({ ...s, loading: false, error })); }
  }, [loader]);
  useEffect(() => { load(false); return subscribe(() => load(true)); }, [load]);
  return { ...state, reload: () => load(true) };
}
