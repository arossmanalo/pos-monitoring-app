import { z } from 'zod';

import type { SupabaseConfig } from './SupabaseReader';

/*
 * Listens to Supabase Realtime (the Phoenix channel protocol over a WebSocket) for changes to the
 * shop tables and turns them into one "something changed" cue. The app never uses what an event
 * carries: it reads the screen's data again through the normal queries, so the figures always
 * come from one place. Realtime applies the tables' select policies, so only shop members get
 * events. The tables must be in the `supabase_realtime` publication (POS supabase/schema.sql).
 */

/** The tables the screens read. */
export const LIVE_TABLES = ['customers', 'orders', 'payments', 'expenses', 'machines', 'machine_unlocks'] as const;

const TOPIC = 'realtime:shop-monitor';
const HEARTBEAT_MS = 25_000;
/** Wait for the tablet's upload to settle: it sends a burst of rows, which should be one reload. */
export const SETTLE_MS = 1_500;
/** But never hold a cue longer than this while changes keep coming. */
export const MAX_SETTLE_MS = 5_000;
const RETRY_DELAYS_MS = [1_000, 2_000, 5_000, 10_000, 30_000];

export type LiveStatus = 'connecting' | 'live' | 'offline';

/** The parts of a WebSocket this needs (the app's own WebSocket, or a fake in tests). */
export interface LiveSocket {
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: (() => void) | null;
  onerror: (() => void) | null;
  send(data: string): void;
  close(): void;
}

function openWebSocket(url: string): LiveSocket {
  const ws = new WebSocket(url);
  const socket: LiveSocket = {
    onopen: null,
    onmessage: null,
    onclose: null,
    onerror: null,
    send: (data) => ws.send(data),
    close: () => ws.close(),
  };
  ws.onopen = () => socket.onopen?.();
  ws.onmessage = (event) => socket.onmessage?.({ data: event.data });
  ws.onclose = () => socket.onclose?.();
  ws.onerror = () => socket.onerror?.();
  return socket;
}

export interface LiveOptions {
  config: SupabaseConfig;
  /** A valid access token; called before joining and every few minutes after. */
  accessToken: () => Promise<string>;
  /** A change reached the cloud (after SETTLE_MS of quiet), or the link came back after a gap. */
  onChange: () => void;
  onStatus: (status: LiveStatus) => void;
  openSocket?: (url: string) => LiveSocket;
}

const message = z.object({
  topic: z.string(),
  event: z.string(),
  payload: z.unknown(),
  ref: z.string().nullable().optional(),
});

const reply = z.object({ status: z.string() }).loose();
const systemReply = z.object({ status: z.string(), extension: z.string().optional() }).loose();

/** How often the access token is checked; the account renews it when it has 10 minutes or less. */
const TOKEN_CHECK_MS = 5 * 60_000;

export class LiveChanges {
  private socket: LiveSocket | null = null;
  private ref = 0;
  private joinRef: string | null = null;
  private token: string | null = null;
  private stopped = true;
  private failures = 0;
  /** True once a join has succeeded, so a later rejoin knows it may have missed changes. */
  private everJoined = false;
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private tokenCheck: ReturnType<typeof setInterval> | null = null;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private settle: ReturnType<typeof setTimeout> | null = null;
  private firstPending: number | null = null;

  constructor(private readonly options: LiveOptions) {}

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    this.connect();
  }

  /** Closes the link (app in the background or signed out); `start` opens it again. */
  stop(): void {
    this.stopped = true;
    this.clearTimers();
    this.closeSocket();
    this.options.onStatus('offline');
  }

  private nextRef(): string {
    this.ref += 1;
    return String(this.ref);
  }

  private send(event: string, payload: object, topic = TOPIC): void {
    this.socket?.send(JSON.stringify({ topic, event, payload, ref: this.nextRef(), join_ref: this.joinRef }));
  }

  private connect(): void {
    this.options.onStatus('connecting');
    const base = this.options.config.url.replace(/^http/, 'ws');
    const url = `${base}/realtime/v1/websocket?apikey=${encodeURIComponent(this.options.config.anonKey)}&vsn=1.0.0`;
    const open = this.options.openSocket ?? openWebSocket;
    const socket = open(url);
    this.socket = socket;
    socket.onopen = () => {
      if (this.socket !== socket) return;
      void this.join();
    };
    socket.onmessage = (event) => {
      if (this.socket === socket) this.receive(event.data);
    };
    socket.onclose = () => {
      if (this.socket === socket) this.lost();
    };
    socket.onerror = () => {
      if (this.socket === socket) this.lost();
    };
  }

  private async join(): Promise<void> {
    let token: string;
    try {
      token = await this.options.accessToken();
    } catch {
      // Signed out or no connection: the account shows that itself; try the link again later.
      this.lost();
      return;
    }
    if (this.stopped || this.socket === null) return;
    this.token = token;
    this.joinRef = this.nextRef();
    this.socket.send(
      JSON.stringify({
        topic: TOPIC,
        event: 'phx_join',
        payload: {
          config: {
            broadcast: { self: false },
            presence: { key: '' },
            postgres_changes: LIVE_TABLES.map((table) => ({ event: '*', schema: 'public', table })),
            private: false,
          },
          access_token: token,
        },
        ref: this.joinRef,
        join_ref: this.joinRef,
      }),
    );
    this.heartbeat = setInterval(() => this.send('heartbeat', {}, 'phoenix'), HEARTBEAT_MS);
    this.tokenCheck = setInterval(() => void this.refreshToken(), TOKEN_CHECK_MS);
  }

  private async refreshToken(): Promise<void> {
    try {
      const token = await this.options.accessToken();
      if (token !== this.token && this.socket !== null) {
        this.token = token;
        this.send('access_token', { access_token: token });
      }
    } catch {
      // The next check, or the server closing the channel, deals with it.
    }
  }

  private receive(data: unknown): void {
    if (typeof data !== 'string') return;
    let parsed: z.infer<typeof message>;
    try {
      const result = message.safeParse(JSON.parse(data));
      if (!result.success) return;
      parsed = result.data;
    } catch {
      return; // Not JSON: nothing this client sent for.
    }
    if (parsed.topic !== TOPIC) return;
    // The join reply only says the channel opened; the change feed answers separately with a
    // `system` message, and only its "ok" means events will come.
    if (parsed.event === 'phx_reply' && parsed.ref === this.joinRef) {
      if (reply.safeParse(parsed.payload).data?.status !== 'ok') this.lost();
      return;
    }
    if (parsed.event === 'system') {
      const system = systemReply.safeParse(parsed.payload).data;
      if (system?.status === 'error') {
        // For example a table not in the publication, or a token that has run out.
        this.lost();
      } else if (system?.status === 'ok' && system.extension === 'postgres_changes') {
        this.subscribed();
      }
      return;
    }
    if (parsed.event === 'phx_error' || parsed.event === 'phx_close') {
      this.lost();
      return;
    }
    if (parsed.event === 'postgres_changes') this.changed();
  }

  private subscribed(): void {
    const rejoin = this.everJoined;
    this.everJoined = true;
    this.failures = 0;
    this.options.onStatus('live');
    // Changes made while the link was down sent no events: read everything again once.
    if (rejoin) this.options.onChange();
  }

  private changed(): void {
    const now = Date.now();
    this.firstPending ??= now;
    if (this.settle !== null) clearTimeout(this.settle);
    const wait = Math.max(0, Math.min(SETTLE_MS, this.firstPending + MAX_SETTLE_MS - now));
    this.settle = setTimeout(() => {
      this.settle = null;
      this.firstPending = null;
      this.options.onChange();
    }, wait);
  }

  private lost(): void {
    this.clearTimers();
    this.closeSocket();
    if (this.stopped) return;
    this.options.onStatus('offline');
    const delay = RETRY_DELAYS_MS[Math.min(this.failures, RETRY_DELAYS_MS.length - 1)];
    this.failures += 1;
    this.retry = setTimeout(() => {
      this.retry = null;
      if (!this.stopped) this.connect();
    }, delay);
  }

  private closeSocket(): void {
    const socket = this.socket;
    this.socket = null;
    this.joinRef = null;
    if (socket === null) return;
    socket.onopen = null;
    socket.onmessage = null;
    socket.onclose = null;
    socket.onerror = null;
    socket.close();
  }

  private clearTimers(): void {
    if (this.heartbeat !== null) clearInterval(this.heartbeat);
    if (this.tokenCheck !== null) clearInterval(this.tokenCheck);
    if (this.retry !== null) clearTimeout(this.retry);
    if (this.settle !== null) clearTimeout(this.settle);
    this.heartbeat = null;
    this.tokenCheck = null;
    this.retry = null;
    this.settle = null;
    this.firstPending = null;
  }
}
