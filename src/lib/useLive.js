import { useCallback, useEffect, useState } from 'react';
import { supabase } from './supabase';

/**
 * Loads data with `loader` and keeps it fresh: re-fetches whenever one of the given
 * tables changes (Supabase Realtime). `loader` must be a stable function reference.
 */
export function useLive(loader, tables) {
  const [state, setState] = useState({ data: null, loading: true, error: null });

  const load = useCallback(async (silent) => {
    if (!silent) setState((s) => ({ ...s, loading: true, error: null }));
    try {
      const data = await loader();
      setState({ data, loading: false, error: null });
    } catch (error) {
      setState((s) => ({ ...s, loading: false, error }));
    }
  }, [loader]);

  useEffect(() => {
    load(false);
    let timer;
    const channel = supabase.channel('live-' + tables.join('-') + '-' + Math.random().toString(36).slice(2));
    tables.forEach((table) => {
      channel.on('postgres_changes', { event: '*', schema: 'public', table }, () => {
        clearTimeout(timer);
        timer = setTimeout(() => load(true), 250);
      });
    });
    channel.subscribe();
    return () => { clearTimeout(timer); supabase.removeChannel(channel); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load]);

  return { ...state, reload: () => load(true) };
}
