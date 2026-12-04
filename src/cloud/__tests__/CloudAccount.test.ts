import { z } from 'zod';

import { CloudAccount, NOT_A_MEMBER, type TokenStore } from '../CloudAccount';
import { CloudError, type CloudSession } from '../SupabaseReader';

const tokenRow = z.object({ token: z.string() });

function memoryStore(initial: string | null = null): TokenStore & { value: string | null } {
  const store = {
    value: initial,
    load: async () => store.value,
    save: async (token: string) => {
      store.value = token;
    },
    clear: async () => {
      store.value = null;
    },
  };
  return store;
}

function session(n: number, expiresAt = 10_000_000): CloudSession {
  return { userId: 'owner', accessToken: `access-${n}`, refreshToken: `refresh-${n}`, expiresAt };
}

/** A cloud with one account whose membership is `role`; each sign-in or renewal issues the next session. */
function fakeReader(role: 'viewer' | 'uploader' | null) {
  let issued = 0;
  const reader = {
    signIn: async (_email: string, _password: string, _now: number) => session(++issued),
    refresh: async (_refreshToken: string, _now: number) => session(++issued),
    signOut: async (_accessToken: string) => undefined,
    first: async <T,>(_token: string, _table: string, _query: string, row: z.ZodType<T>) =>
      role === null ? null : row.parse({ role }),
    selectAll: async <T,>(token: string, _table: string, _query: string, row: z.ZodType<T>) => [row.parse({ token })],
    selectIn: async <T,>(
      _token: string,
      _table: string,
      _column: string,
      _keys: readonly (string | number)[],
      _query: string,
      _row: z.ZodType<T>,
    ): Promise<T[]> => [],
  };
  return {
    reader,
    signIn: jest.spyOn(reader, 'signIn'),
    refresh: jest.spyOn(reader, 'refresh'),
    signOut: jest.spyOn(reader, 'signOut'),
    selectAll: jest.spyOn(reader, 'selectAll'),
  };
}

describe('CloudAccount', () => {
  it('lets a listed viewer in and keeps the refresh token', async () => {
    const store = memoryStore();
    const account = new CloudAccount(fakeReader('viewer').reader, store, jest.fn(), () => 0);
    await expect(account.signIn(' owner@shop.ph ', 'pw')).resolves.toBe('viewer');
    expect(store.value).toBe('refresh-1');
  });

  it('refuses an account that is not in cloud_members and ends its session', async () => {
    const store = memoryStore();
    const fake = fakeReader(null);
    const account = new CloudAccount(fake.reader, store, jest.fn(), () => 0);
    await expect(account.signIn('stranger@x.ph', 'pw')).rejects.toThrow(NOT_A_MEMBER);
    expect(fake.signOut).toHaveBeenCalledWith('access-1');
    expect(store.value).toBeNull();
    await expect(account.source.all('orders', 'select=id', tokenRow)).rejects.toMatchObject({ kind: 'auth' });
  });

  it('drops a saved sign-in whose account was taken out of cloud_members', async () => {
    const store = memoryStore('saved');
    const account = new CloudAccount(fakeReader(null).reader, store, jest.fn(), () => 0);
    await expect(account.restore()).rejects.toThrow(NOT_A_MEMBER);
    expect(store.value).toBeNull();
  });

  it('renews a token about to expire once, even for reads that start together', async () => {
    let now = 0;
    const fake = fakeReader('viewer');
    fake.signIn.mockResolvedValueOnce(session(0, 30_000));
    const account = new CloudAccount(fake.reader, memoryStore(), jest.fn(), () => now);
    await account.signIn('owner@shop.ph', 'pw');
    now = 1_000;
    const rows = await Promise.all([
      account.source.all('orders', 'q', tokenRow),
      account.source.all('payments', 'q', tokenRow),
    ]);
    expect(fake.refresh).toHaveBeenCalledTimes(1);
    expect(rows).toEqual([[{ token: 'access-1' }], [{ token: 'access-1' }]]);
  });

  it('signs out and says why when the cloud refuses the renewal', async () => {
    const fake = fakeReader('viewer');
    fake.selectAll.mockRejectedValueOnce(new CloudError('auth', 'expired'));
    fake.refresh.mockRejectedValueOnce(new CloudError('auth', 'Your sign-in has expired. Sign in again.'));
    const store = memoryStore();
    const onSignedOut = jest.fn();
    const account = new CloudAccount(fake.reader, store, onSignedOut, () => 0);
    await account.signIn('owner@shop.ph', 'pw');
    await expect(account.source.all('orders', 'q', tokenRow)).rejects.toMatchObject({ kind: 'auth' });
    expect(onSignedOut).toHaveBeenCalledWith('Your sign-in has expired. Sign in again.');
    expect(store.value).toBeNull();
  });

  it('keeps the saved sign-in when the cloud cannot be reached', async () => {
    const fake = fakeReader('viewer');
    fake.refresh.mockRejectedValueOnce(new CloudError('network', 'offline'));
    const store = memoryStore('saved');
    await expect(new CloudAccount(fake.reader, store, jest.fn(), () => 0).restore()).rejects.toMatchObject({ kind: 'network' });
    expect(store.value).toBe('saved');
  });
});
