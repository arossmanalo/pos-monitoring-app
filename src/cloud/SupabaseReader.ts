import { z } from 'zod';

/**
 * Reads the shop's cloud copy through Supabase's plain HTTP API (Auth and PostgREST) with `fetch`.
 * The app only ever reads: the owner's account is a read-only `viewer` in the cloud, and this file
 * has no way to write.
 */

export interface SupabaseConfig {
  /** e.g. https://abcd.supabase.co */
  url: string;
  /** The project's publishable (anon) key. Public by design: Row Level Security guards the data. */
  anonKey: string;
}

/** Read from `.env` when the app is bundled; null when it is missing. */
function readConfig(): SupabaseConfig | null {
  const url = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim().replace(/\/+$/, '') ?? '';
  const anonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY?.trim() ?? '';
  return url !== '' && anonKey !== '' ? { url, anonKey } : null;
}

export const SUPABASE_CONFIG = readConfig();

export interface CloudSession {
  userId: string;
  accessToken: string;
  refreshToken: string;
  /** Epoch ms when the access token stops working. */
  expiresAt: number;
}

/**
 * - auth: the email, password or saved sign-in was refused; signing in again fixes it.
 * - network: the cloud could not be reached; trying later may work.
 * - server: the cloud answered with an error (for example a table missing from its setup).
 */
export type CloudErrorKind = 'auth' | 'network' | 'server';

export class CloudError extends Error {
  constructor(
    readonly kind: CloudErrorKind,
    message: string,
  ) {
    super(message);
    this.name = 'CloudError';
  }
}

const REQUEST_TIMEOUT_MS = 20_000;
/** Supabase returns at most 1000 rows a request; every list is read in pages of this size. */
export const PAGE_SIZE = 1000;
/** Ids per `in` filter: 100 quoted ids stay around 2 KB of URL. */
export const IN_CHUNK = 100;

const tokenReply = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1),
  expires_in: z.number().positive(),
  user: z.object({ id: z.string().min(1) }),
});

const errorReply = z
  .object({
    error_description: z.string().optional(),
    msg: z.string().optional(),
    message: z.string().optional(),
  })
  .loose();

async function readError(response: Response): Promise<string> {
  let text = '';
  try {
    text = await response.text();
    const parsed = errorReply.safeParse(JSON.parse(text));
    if (parsed.success) {
      const message = parsed.data.error_description ?? parsed.data.msg ?? parsed.data.message;
      if (message) return message;
    }
  } catch {
    // Not JSON: fall back to the raw text (or the status) below.
  }
  return text.slice(0, 200) || `HTTP ${response.status}`;
}

/** How Postgres and PostgREST word a column, table or view that the cloud's SQL setup has not made. */
const MISSING_SETUP = /does not exist|could not find the table/i;

/** PostgREST `in` list; values are double-quoted so ids with letters or commas stay whole. */
export function inList(keys: readonly (string | number)[]): string {
  const quoted = keys.map((key) =>
    typeof key === 'number' ? String(key) : `"${key.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`,
  );
  return `in.(${quoted.join(',')})`;
}

export class SupabaseReader {
  constructor(
    private readonly config: SupabaseConfig,
    private readonly fetcher: typeof fetch = fetch,
  ) {}

  private async request(path: string, init: RequestInit): Promise<Response> {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), REQUEST_TIMEOUT_MS);
    try {
      return await this.fetcher(`${this.config.url}${path}`, { ...init, signal: abort.signal });
    } catch {
      throw new CloudError('network', 'The cloud could not be reached. Check the Wi-Fi or mobile data.');
    } finally {
      clearTimeout(timer);
    }
  }

  private async token(grant: 'password' | 'refresh_token', body: object, now: number): Promise<CloudSession> {
    const response = await this.request(`/auth/v1/token?grant_type=${grant}`, {
      method: 'POST',
      headers: { apikey: this.config.anonKey, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (response.status === 400 || response.status === 401 || response.status === 403) {
      const reason = await readError(response);
      throw new CloudError(
        'auth',
        grant === 'password'
          ? `That email and password were not accepted (${reason}).`
          : 'Your sign-in has expired. Sign in again.',
      );
    }
    if (!response.ok) throw new CloudError('server', `Signing in failed: ${await readError(response)}`);
    const parsed = tokenReply.safeParse(await response.json());
    if (!parsed.success) throw new CloudError('server', 'The cloud sent a sign-in reply this app does not understand.');
    return {
      userId: parsed.data.user.id,
      accessToken: parsed.data.access_token,
      refreshToken: parsed.data.refresh_token,
      expiresAt: now + parsed.data.expires_in * 1000,
    };
  }

  signIn(email: string, password: string, now: number): Promise<CloudSession> {
    return this.token('password', { email, password }, now);
  }

  refresh(refreshToken: string, now: number): Promise<CloudSession> {
    return this.token('refresh_token', { refresh_token: refreshToken }, now);
  }

  /** Ends the session in the cloud too, so the saved refresh token stops working. */
  async signOut(accessToken: string): Promise<void> {
    const response = await this.request('/auth/v1/logout', {
      method: 'POST',
      headers: { apikey: this.config.anonKey, Authorization: `Bearer ${accessToken}` },
    });
    // 401: the access token had already expired, so there is nothing left to end.
    if (!response.ok && response.status !== 401) {
      throw new CloudError('server', `Signing out failed: ${await readError(response)}`);
    }
  }

  /** Rows for a full PostgREST query string, e.g. `select=id,total&placed_at=gte.123&limit=1`. */
  private async get<T>(accessToken: string, table: string, query: string, row: z.ZodType<T>): Promise<T[]> {
    const response = await this.request(`/rest/v1/${table}?${query}`, {
      method: 'GET',
      headers: { apikey: this.config.anonKey, Authorization: `Bearer ${accessToken}` },
    });
    if (response.status === 401) throw new CloudError('auth', 'Your sign-in has expired. Sign in again.');
    if (!response.ok) {
      const reason = await readError(response);
      if (MISSING_SETUP.test(reason)) {
        throw new CloudError(
          'server',
          `The cloud is missing part of its setup (${reason}). Run the latest supabase/schema.sql from the POS project in the Supabase SQL Editor.`,
        );
      }
      throw new CloudError('server', `Reading ${table} failed: ${reason}`);
    }
    const parsed = z.array(row).safeParse(await response.json());
    if (!parsed.success) {
      throw new CloudError('server', `The cloud's ${table} rows are not in the shape this app expects. Update the app.`);
    }
    return parsed.data;
  }

  /**
   * Every row matching the query, read page by page. The query must order by a unique column (or
   * end with one) so that pages neither skip nor repeat rows.
   */
  async selectAll<T>(accessToken: string, table: string, query: string, row: z.ZodType<T>): Promise<T[]> {
    const rows: T[] = [];
    for (let offset = 0; ; offset += PAGE_SIZE) {
      const page = await this.get(accessToken, table, `${query}&limit=${PAGE_SIZE}&offset=${offset}`, row);
      rows.push(...page);
      if (page.length < PAGE_SIZE) return rows;
    }
  }

  /** The first row the query gives (it should order the rows), or null when there is none. */
  async first<T>(accessToken: string, table: string, query: string, row: z.ZodType<T>): Promise<T | null> {
    const rows = await this.get(accessToken, table, `${query}&limit=1`, row);
    return rows[0] ?? null;
  }

  /** Rows whose `column` is one of `keys`, asked for in parts to keep each URL short. */
  async selectIn<T>(
    accessToken: string,
    table: string,
    column: string,
    keys: readonly (string | number)[],
    query: string,
    row: z.ZodType<T>,
  ): Promise<T[]> {
    const unique = [...new Set(keys)];
    const rows: T[] = [];
    for (let start = 0; start < unique.length; start += IN_CHUNK) {
      const filter = `${column}=${encodeURIComponent(inList(unique.slice(start, start + IN_CHUNK)))}`;
      rows.push(...(await this.selectAll(accessToken, table, `${query}&${filter}`, row)));
    }
    return rows;
  }
}
