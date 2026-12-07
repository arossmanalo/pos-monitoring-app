import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { AppState } from 'react-native';

import { LiveChanges, type LiveStatus } from '@/cloud/LiveChanges';
import { SUPABASE_CONFIG } from '@/cloud/SupabaseReader';

import { useAccount } from './account';

interface LiveValue {
  /** Goes up each time the shop's data changed in the cloud, or the app came back to the front. */
  version: number;
  status: LiveStatus;
}

const LiveContext = createContext<LiveValue>({ version: 0, status: 'offline' });

/** Renew the token when it has 10 minutes or less, so the live link never holds a dead one. */
const LIVE_TOKEN_MARGIN_MS = 10 * 60_000;

/**
 * Keeps a live link to the cloud while someone is signed in and the app is in front, so screens
 * reload by themselves when the tablet uploads. In the background the link is closed; coming back
 * reloads the screen in view, since changes made meanwhile sent nothing.
 */
export function LiveProvider({ children }: { children: ReactNode }) {
  const { state, accessToken } = useAccount();
  const signedIn = state.status === 'signed-in';
  const [version, setVersion] = useState(0);
  const [status, setStatus] = useState<LiveStatus>('offline');

  useEffect(() => {
    if (!signedIn || SUPABASE_CONFIG === null) return;
    const live = new LiveChanges({
      config: SUPABASE_CONFIG,
      accessToken: () => accessToken(LIVE_TOKEN_MARGIN_MS),
      onChange: () => setVersion((n) => n + 1),
      onStatus: setStatus,
    });
    if (AppState.currentState === 'active') live.start();
    let wasActive = AppState.currentState === 'active';
    const subscription = AppState.addEventListener('change', (next) => {
      const active = next === 'active';
      if (active === wasActive) return;
      wasActive = active;
      if (active) {
        live.start();
        setVersion((n) => n + 1);
      } else {
        live.stop();
      }
    });
    return () => {
      subscription.remove();
      live.stop();
    };
  }, [signedIn, accessToken]);

  const value = useMemo(() => ({ version, status }), [version, status]);
  return <LiveContext.Provider value={value}>{children}</LiveContext.Provider>;
}

export function useLive(): LiveValue {
  return useContext(LiveContext);
}
