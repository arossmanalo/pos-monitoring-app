import { z } from 'zod';

import { CloudError, inList, PAGE_SIZE, SupabaseReader } from '../SupabaseReader';

const config = { url: 'https://shop.supabase.co', anonKey: 'publishable' };
const row = z.object({ id: z.number() });

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

describe('SupabaseReader', () => {
  it('reads every page until a short one comes back', async () => {
    const urls: string[] = [];
    const fetcher = jest.fn(async (url: string | URL | Request) => {
      urls.push(String(url));
      const offset = Number(/offset=(\d+)/.exec(String(url))?.[1]);
      const count = offset === 0 ? PAGE_SIZE : 3;
      return json(Array.from({ length: count }, (_, i) => ({ id: offset + i })));
    });
    const reader = new SupabaseReader(config, fetcher as typeof fetch);
    const rows = await reader.selectAll('token', 'payments', 'select=id&order=id.asc', row);
    expect(rows).toHaveLength(PAGE_SIZE + 3);
    expect(urls).toEqual([
      `https://shop.supabase.co/rest/v1/payments?select=id&order=id.asc&limit=${PAGE_SIZE}&offset=0`,
      `https://shop.supabase.co/rest/v1/payments?select=id&order=id.asc&limit=${PAGE_SIZE}&offset=${PAGE_SIZE}`,
    ]);
  });

  it('sends the publishable key and the access token', async () => {
    const fetcher = jest.fn(async (_url: string | URL | Request, _init?: RequestInit) => json([]));
    await new SupabaseReader(config, fetcher as typeof fetch).selectAll('abc', 'orders', 'select=id', row);
    expect(fetcher.mock.calls[0][1]?.headers).toEqual({ apikey: 'publishable', Authorization: 'Bearer abc' });
  });

  it('refuses rows in a shape the app does not know', async () => {
    const fetcher = jest.fn(async () => json([{ id: 'not a number' }]));
    await expect(new SupabaseReader(config, fetcher as typeof fetch).selectAll('t', 'orders', 'select=id', row)).rejects.toThrow(
      /not in the shape/,
    );
  });

  it('reports an expired token as an auth error', async () => {
    const fetcher = jest.fn(async () => json({ message: 'JWT expired' }, 401));
    const read = new SupabaseReader(config, fetcher as typeof fetch).selectAll('t', 'orders', 'select=id', row);
    await expect(read).rejects.toMatchObject({ kind: 'auth' });
  });

  it('points to the SQL setup when the cloud lacks a column or view', async () => {
    const fetcher = jest.fn(async () => json({ code: '42703', message: 'column cloud_members.role does not exist' }, 400));
    const read = new SupabaseReader(config, fetcher as typeof fetch).first('t', 'cloud_members', 'select=role', row);
    await expect(read).rejects.toThrow(/Run the latest supabase\/schema.sql/);
  });

  it('splits long id lists into several short requests', async () => {
    const fetcher = jest.fn(async () => json([]));
    const ids = Array.from({ length: 250 }, (_, i) => `T${i}`);
    await new SupabaseReader(config, fetcher as typeof fetch).selectIn('t', 'orders', 'id', ids, 'select=id', row);
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it('keeps the user id from a sign-in', async () => {
    const fetcher = jest.fn(async () =>
      json({ access_token: 'a', refresh_token: 'r', expires_in: 3600, user: { id: 'user-1' } }),
    );
    const session = await new SupabaseReader(config, fetcher as typeof fetch).signIn('o@x.ph', 'pw', 1000);
    expect(session).toEqual({ userId: 'user-1', accessToken: 'a', refreshToken: 'r', expiresAt: 1000 + 3600 * 1000 });
  });

  it('says plainly when the password is wrong', async () => {
    const fetcher = jest.fn(async () => json({ error_description: 'Invalid login credentials' }, 400));
    const signIn = new SupabaseReader(config, fetcher as typeof fetch).signIn('o@x.ph', 'bad', 0);
    await expect(signIn).rejects.toBeInstanceOf(CloudError);
    await expect(signIn).rejects.toThrow(/Invalid login credentials/);
  });

  it('quotes ids so commas and quotes cannot break the filter', () => {
    expect(inList(['T1', 'a,b', 'say "hi"', 7])).toBe('in.("T1","a,b","say \\"hi\\"",7)');
  });
});
