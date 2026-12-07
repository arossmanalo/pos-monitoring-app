import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';

import type { ShopSource } from '@/data/shopData';

import { useAccount } from './account';
import { useLive } from './live';

export interface CloudData<T> {
  /** The latest data for the current key; kept while a refresh runs. */
  data: T | null;
  error: string | null;
  /** True during the first load of a key (nothing to show yet). */
  loading: boolean;
  /** True while a pull-to-refresh runs; reloads on their own (live updates, refocus) show nothing. */
  refreshing: boolean;
  reload(): void;
}

/**
 * Reads from the cloud for a screen: loads when the screen comes into view, whenever `key`
 * changes (a different day, say) and, while it is in view, whenever the live link says the
 * shop's data changed. A late answer for an older request never replaces a newer one.
 */
export function useCloudData<T>(key: string, load: (source: ShopSource) => Promise<T>): CloudData<T> {
  const { source } = useAccount();
  const { version } = useLive();
  const [loaded, setLoaded] = useState<{ key: string; data: T } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [pulling, setPulling] = useState(false);
  const latest = useRef(0);
  const loadRef = useRef(load);
  useEffect(() => {
    loadRef.current = load;
  });

  const run = useCallback(() => {
    const request = ++latest.current;
    setBusy(true);
    loadRef.current(source).then(
      (data) => {
        if (request !== latest.current) return;
        setLoaded({ key, data });
        setError(null);
        setBusy(false);
        setPulling(false);
      },
      (failure: unknown) => {
        if (request !== latest.current) return;
        setError(failure instanceof Error ? failure.message : 'The shop data could not be loaded.');
        setBusy(false);
        setPulling(false);
      },
    );
  }, [key, source]);

  const focused = useRef(false);
  const runRef = useRef(run);
  useEffect(() => {
    runRef.current = run;
  });

  useFocusEffect(
    useCallback(() => {
      focused.current = true;
      run();
      return () => {
        focused.current = false;
      };
    }, [run]),
  );

  // The shop's data changed in the cloud: reload if this screen is in view. Screens out of view
  // reload when they come back into view anyway.
  useEffect(() => {
    if (version > 0 && focused.current) runRef.current();
  }, [version]);

  const pull = useCallback(() => {
    setPulling(true);
    run();
  }, [run]);

  const current = loaded !== null && loaded.key === key ? loaded.data : null;
  return {
    data: current,
    error,
    loading: busy && current === null,
    refreshing: pulling && current !== null,
    reload: pull,
  };
}
