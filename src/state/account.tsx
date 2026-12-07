import * as SecureStore from 'expo-secure-store';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';

import { CloudAccount, type MemberRole, type TokenStore } from '@/cloud/CloudAccount';
import { CloudError, SUPABASE_CONFIG, SupabaseReader } from '@/cloud/SupabaseReader';
import type { ShopSource } from '@/data/shopData';

const REFRESH_TOKEN_KEY = 'cloudRefreshToken';

const secureTokenStore: TokenStore = {
  load: () => SecureStore.getItemAsync(REFRESH_TOKEN_KEY),
  save: (token) => SecureStore.setItemAsync(REFRESH_TOKEN_KEY, token),
  clear: () => SecureStore.deleteItemAsync(REFRESH_TOKEN_KEY),
};

export type AccountState =
  | { status: 'not-set-up' }
  | { status: 'loading' }
  /** The saved sign-in could not be checked (no connection); `retry` tries again. */
  | { status: 'offline'; message: string }
  | { status: 'signed-out'; notice: string | null }
  | { status: 'signed-in'; role: MemberRole };

interface AccountContextValue {
  state: AccountState;
  source: ShopSource;
  /** A token that stays valid for at least `marginMs` more (for the live updates link). */
  accessToken(marginMs?: number): Promise<string>;
  signIn(email: string, password: string): Promise<void>;
  signOut(): Promise<void>;
  retry(): void;
}

const AccountContext = createContext<AccountContextValue | null>(null);

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : 'Something went wrong. Try again.';
}

export function AccountProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<AccountState>(
    SUPABASE_CONFIG === null ? { status: 'not-set-up' } : { status: 'loading' },
  );
  const [attempt, setAttempt] = useState(0);
  const account = useMemo(
    () =>
      SUPABASE_CONFIG === null
        ? null
        : new CloudAccount(new SupabaseReader(SUPABASE_CONFIG), secureTokenStore, (reason) =>
            setState({ status: 'signed-out', notice: reason }),
          ),
    [],
  );

  useEffect(() => {
    if (account === null) return;
    let cancelled = false;
    account.restore().then(
      (role) => {
        if (!cancelled) setState(role === null ? { status: 'signed-out', notice: null } : { status: 'signed-in', role });
      },
      (error: unknown) => {
        if (cancelled) return;
        if (error instanceof CloudError && error.kind === 'auth') {
          setState({ status: 'signed-out', notice: error.message });
        } else {
          setState({ status: 'offline', message: messageOf(error) });
        }
      },
    );
    return () => {
      cancelled = true;
    };
  }, [account, attempt]);

  const signIn = useCallback(
    async (email: string, password: string) => {
      if (account === null) return;
      const role = await account.signIn(email, password);
      setState({ status: 'signed-in', role });
    },
    [account],
  );

  const accessToken = useCallback(
    (marginMs?: number) => (account === null ? notSetUp() : account.accessToken(marginMs)),
    [account],
  );

  const signOut = useCallback(async () => {
    if (account === null) return;
    try {
      await account.signOut();
    } catch {
      // The saved token is already gone from this phone, so it is signed out here either way.
    }
    setState({ status: 'signed-out', notice: null });
  }, [account]);

  const value = useMemo<AccountContextValue>(
    () => ({
      state,
      source: account?.source ?? unavailableSource,
      accessToken,
      signIn,
      signOut,
      retry: () => {
        setState({ status: 'loading' });
        setAttempt((n) => n + 1);
      },
    }),
    [state, account, accessToken, signIn, signOut],
  );

  return <AccountContext.Provider value={value}>{children}</AccountContext.Provider>;
}

const notSetUp = () => Promise.reject(new CloudError('server', 'This app is not set up for the cloud yet.'));
const unavailableSource: ShopSource = { all: notSetUp, first: notSetUp, in: notSetUp };

export function useAccount(): AccountContextValue {
  const value = useContext(AccountContext);
  if (value === null) throw new Error('useAccount is used outside AccountProvider.');
  return value;
}
