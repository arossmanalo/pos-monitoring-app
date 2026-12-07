import { memberRow, MEMBER_SELECT } from './rows';
import { CloudError, type CloudSession, type SupabaseReader } from './SupabaseReader';
import type { ShopSource } from '@/data/shopData';

/** Where the refresh token is kept between app starts (the device's secure storage in the app). */
export interface TokenStore {
  load(): Promise<string | null>;
  save(refreshToken: string): Promise<void>;
  clear(): Promise<void>;
}

export type MemberRole = 'uploader' | 'viewer';

/** Renew the access token this long before it expires, so a request never goes out with a dead one. */
const RENEW_MARGIN_MS = 60_000;

export const NOT_A_MEMBER =
  "This account is not allowed to see the shop's data. Ask whoever set up the cloud to add it as a viewer.";

type Reader = Pick<SupabaseReader, 'signIn' | 'refresh' | 'signOut' | 'selectAll' | 'first' | 'selectIn'>;

/**
 * The signed-in owner: keeps the session fresh, saves the refresh token, and lets in only accounts
 * listed in the cloud's `cloud_members`. Row Level Security would show a non-member empty tables;
 * checking here tells them plainly instead of showing a shop with no data.
 */
export class CloudAccount {
  private session: CloudSession | null = null;
  private renewing: Promise<CloudSession> | null = null;

  constructor(
    private readonly reader: Reader,
    private readonly store: TokenStore,
    /** Called when the cloud refuses the saved sign-in, so the app can show the sign-in screen. */
    private readonly onSignedOut: (reason: string) => void,
    private readonly now: () => number = Date.now,
  ) {}

  private async roleOf(session: CloudSession): Promise<MemberRole | null> {
    const row = await this.reader.first(
      session.accessToken,
      'cloud_members',
      `${MEMBER_SELECT}&user_id=eq.${encodeURIComponent(session.userId)}`,
      memberRow,
    );
    return row?.role ?? null;
  }

  /** Signs in with the saved token. Null when nothing is saved. */
  async restore(): Promise<MemberRole | null> {
    const saved = await this.store.load();
    if (saved === null) return null;
    let session: CloudSession;
    try {
      session = await this.reader.refresh(saved, this.now());
    } catch (error) {
      if (error instanceof CloudError && error.kind === 'auth') await this.store.clear();
      throw error;
    }
    await this.store.save(session.refreshToken);
    const role = await this.roleOf(session);
    if (role === null) {
      await this.store.clear();
      throw new CloudError('auth', NOT_A_MEMBER);
    }
    this.session = session;
    return role;
  }

  async signIn(email: string, password: string): Promise<MemberRole> {
    const session = await this.reader.signIn(email.trim(), password, this.now());
    const role = await this.roleOf(session);
    if (role === null) {
      try {
        await this.reader.signOut(session.accessToken);
      } catch {
        // The account still gets no data from the cloud; a session left open there harms nothing.
      }
      throw new CloudError('auth', NOT_A_MEMBER);
    }
    await this.store.save(session.refreshToken);
    this.session = session;
    return role;
  }

  async signOut(): Promise<void> {
    const session = this.session;
    this.session = null;
    await this.store.clear();
    if (session !== null) await this.reader.signOut(session.accessToken);
  }

  /** A fresh session; concurrent callers share one renewal so a rotated refresh token is used once. */
  private renew(): Promise<CloudSession> {
    const current = this.session;
    if (current === null) return Promise.reject(new CloudError('auth', 'Sign in to see the shop.'));
    if (this.renewing === null) {
      this.renewing = this.reader
        .refresh(current.refreshToken, this.now())
        .then(async (session) => {
          this.session = session;
          await this.store.save(session.refreshToken);
          return session;
        })
        .catch(async (error: unknown) => {
          if (error instanceof CloudError && error.kind === 'auth') {
            this.session = null;
            await this.store.clear();
            this.onSignedOut(error.message);
          }
          throw error;
        })
        .finally(() => {
          this.renewing = null;
        });
    }
    return this.renewing;
  }

  /** An access token that stays valid for at least `marginMs` more, renewed first if needed. */
  async accessToken(marginMs = RENEW_MARGIN_MS): Promise<string> {
    const current = this.session;
    if (current === null) throw new CloudError('auth', 'Sign in to see the shop.');
    const session = current.expiresAt - marginMs <= this.now() ? await this.renew() : current;
    return session.accessToken;
  }

  private async withToken<T>(read: (accessToken: string) => Promise<T>): Promise<T> {
    const token = await this.accessToken();
    try {
      return await read(token);
    } catch (error) {
      if (!(error instanceof CloudError) || error.kind !== 'auth') throw error;
      // The token was refused early (revoked, or the clock is off): renew once and try again.
      const renewed = await this.renew();
      return read(renewed.accessToken);
    }
  }

  readonly source: ShopSource = {
    all: (table, query, row) => this.withToken((token) => this.reader.selectAll(token, table, query, row)),
    first: (table, query, row) => this.withToken((token) => this.reader.first(token, table, query, row)),
    in: (table, column, keys, query, row) =>
      keys.length === 0
        ? Promise.resolve([])
        : this.withToken((token) => this.reader.selectIn(token, table, column, keys, query, row)),
  };
}
