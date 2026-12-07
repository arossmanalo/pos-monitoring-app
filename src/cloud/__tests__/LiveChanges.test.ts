import { LIVE_TABLES, LiveChanges, MAX_SETTLE_MS, SETTLE_MS, type LiveSocket, type LiveStatus } from '../LiveChanges';

interface Sent {
  topic: string;
  event: string;
  payload: Record<string, unknown>;
  ref: string;
}

class FakeSocket implements LiveSocket {
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  sent: Sent[] = [];
  closed = false;

  constructor(readonly url: string) {}

  send(data: string): void {
    this.sent.push(JSON.parse(data) as Sent);
  }

  close(): void {
    this.closed = true;
  }

  receive(message: object): void {
    this.onmessage?.({ data: JSON.stringify(message) });
  }

  join(): Sent | undefined {
    return this.sent.find((m) => m.event === 'phx_join');
  }

  acceptJoin(): void {
    const join = this.join();
    if (join === undefined) throw new Error('No join was sent.');
    this.receive({ topic: join.topic, event: 'phx_reply', payload: { status: 'ok', response: {} }, ref: join.ref });
    this.system('ok');
  }

  system(status: 'ok' | 'error'): void {
    this.receive({
      topic: 'realtime:shop-monitor',
      event: 'system',
      payload: { status, extension: 'postgres_changes', message: status === 'ok' ? 'Subscribed to PostgreSQL' : 'Unable to subscribe' },
      ref: null,
    });
  }

  change(): void {
    this.receive({ topic: 'realtime:shop-monitor', event: 'postgres_changes', payload: { data: {} }, ref: null });
  }
}

/** Lets the awaited access token resolve. */
const settlePromises = () => Promise.resolve().then(() => Promise.resolve());

function setUp(token: () => Promise<string> = async () => 'token-1') {
  const sockets: FakeSocket[] = [];
  const statuses: LiveStatus[] = [];
  const onChange = jest.fn();
  const live = new LiveChanges({
    config: { url: 'https://shop.supabase.co', anonKey: 'publishable' },
    accessToken: token,
    onChange,
    onStatus: (status) => statuses.push(status),
    openSocket: (url) => {
      const socket = new FakeSocket(url);
      sockets.push(socket);
      return socket;
    },
  });
  return { live, sockets, statuses, onChange, latest: () => sockets[sockets.length - 1] };
}

async function connect(fake: ReturnType<typeof setUp>): Promise<FakeSocket> {
  fake.live.start();
  const socket = fake.latest();
  socket.onopen?.();
  await settlePromises();
  return socket;
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('LiveChanges', () => {
  it('joins every shop table with the publishable key and the signed-in token', async () => {
    const fake = setUp();
    const socket = await connect(fake);
    expect(socket.url).toBe('wss://shop.supabase.co/realtime/v1/websocket?apikey=publishable&vsn=1.0.0');
    const join = socket.join();
    expect(join?.payload.access_token).toBe('token-1');
    expect(join?.payload.config).toMatchObject({
      postgres_changes: LIVE_TABLES.map((table) => ({ event: '*', schema: 'public', table })),
    });
    socket.acceptJoin();
    expect(fake.statuses).toEqual(['connecting', 'live']);
  });

  it('turns a burst of changes into one cue once they settle', async () => {
    const fake = setUp();
    const socket = await connect(fake);
    socket.acceptJoin();
    socket.change();
    jest.advanceTimersByTime(SETTLE_MS - 100);
    socket.change();
    jest.advanceTimersByTime(SETTLE_MS - 100);
    expect(fake.onChange).not.toHaveBeenCalled();
    jest.advanceTimersByTime(100);
    expect(fake.onChange).toHaveBeenCalledTimes(1);
  });

  it('does not hold a cue back forever while changes keep coming', async () => {
    const fake = setUp();
    const socket = await connect(fake);
    socket.acceptJoin();
    for (let elapsed = 0; elapsed < MAX_SETTLE_MS; elapsed += 1000) {
      socket.change();
      jest.advanceTimersByTime(1000);
    }
    expect(fake.onChange).toHaveBeenCalledTimes(1);
  });

  it('reconnects after the link drops and reads again for what it missed', async () => {
    const fake = setUp();
    const first = await connect(fake);
    first.acceptJoin();
    first.onclose?.();
    expect(fake.statuses).toContain('offline');
    expect(fake.onChange).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1000);
    const second = fake.latest();
    expect(second).not.toBe(first);
    second.onopen?.();
    await settlePromises();
    second.acceptJoin();
    expect(fake.onChange).toHaveBeenCalledTimes(1);
    expect(fake.statuses[fake.statuses.length - 1]).toBe('live');
  });

  it('backs off and does not reload while the change feed keeps refusing the subscription', async () => {
    const fake = setUp();
    let socket = await connect(fake);
    for (const wait of [1000, 2000, 5000]) {
      const join = socket.join();
      socket.receive({ topic: join?.topic, event: 'phx_reply', payload: { status: 'ok' }, ref: join?.ref });
      socket.system('error');
      jest.advanceTimersByTime(wait - 1);
      expect(fake.latest()).toBe(socket);
      jest.advanceTimersByTime(1);
      socket = fake.latest();
      socket.onopen?.();
      await settlePromises();
    }
    expect(fake.onChange).not.toHaveBeenCalled();
    expect(fake.statuses).not.toContain('live');
  });

  it('treats a refused join as a lost link', async () => {
    const fake = setUp();
    const socket = await connect(fake);
    const join = socket.join();
    socket.receive({ topic: join?.topic, event: 'phx_reply', payload: { status: 'error' }, ref: join?.ref });
    expect(socket.closed).toBe(true);
    expect(fake.statuses[fake.statuses.length - 1]).toBe('offline');
  });

  it('sends the renewed token on the open channel', async () => {
    let token = 'token-1';
    const fake = setUp(async () => token);
    const socket = await connect(fake);
    socket.acceptJoin();
    token = 'token-2';
    jest.advanceTimersByTime(5 * 60_000);
    await settlePromises();
    expect(socket.sent.find((m) => m.event === 'access_token')?.payload).toEqual({ access_token: 'token-2' });
  });

  it('keeps the link alive with heartbeats', async () => {
    const fake = setUp();
    const socket = await connect(fake);
    socket.acceptJoin();
    jest.advanceTimersByTime(25_000);
    expect(socket.sent.some((m) => m.topic === 'phoenix' && m.event === 'heartbeat')).toBe(true);
  });

  it('stays closed once stopped', async () => {
    const fake = setUp();
    const socket = await connect(fake);
    socket.acceptJoin();
    fake.live.stop();
    expect(socket.closed).toBe(true);
    jest.advanceTimersByTime(60_000);
    expect(fake.sockets).toHaveLength(1);
  });
});
