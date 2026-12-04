import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';

import type { ShopSource } from '@/data/shopData';

import { useAccount } from './account';

export interface CloudData<T> {
  /** The latest data for the current key; kept while a refresh runs. */
  data: T | null;
  error: string | null;
  /** True during the first load of a key (nothing to show yet). */
  loading: boolean;
  /** True while a pull-to-refresh or a refocus reload runs over data already shown. */
  refreshing: boolean;
  reload(): void;
}

/**
 * Reads from the cloud for a screen: loads when the screen comes into view and whenever `key`
 * changes (a different day, say). A late answer for an older request never replaces a newer one.
 */
export function useCloudData<T>(key: string, load: (source: ShopSource) => Promise<T>): CloudData<T> {
  const { source } = useAccount();
  const [loaded, setLoaded] = useState<{ key: string; data: T } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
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
      },
      (failure: unknown) => {
        if (request !== latest.current) return;
        setError(failure instanceof Error ? failure.message : 'The shop data could not be loaded.');
        setBusy(false);
      },
    );
  }, [key, source]);

  useFocusEffect(run);

  const current = loaded !== null && loaded.key === key ? loaded.data : null;
  return {
    data: current,
    error,
    loading: busy && current === null,
    refreshing: busy && current !== null,
    reload: run,
  };
}
