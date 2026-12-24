import type { z } from 'zod';

import type { CustomerRow, EventRow, MachineRow, OrderRow, PaymentRow, SettingRow } from '@/cloud/rows';
import { shopDayRange, shopMidnight } from '@/domain/dates';
import { machineUseDay } from '@/domain/machineUse';
import { DEFAULT_OPENING_HOURS } from '@/domain/shopHours';

import { loadDay, loadDayTotals, loadMachineUse, machineInUse, machineUse, toOpenOrders, toUnpaid, type ShopSource } from '../shopData';

const DEC4 = shopMidnight(2026, 11, 4);
const DEC3 = shopMidnight(2026, 11, 3);
const at = (dayStart: number, hour: number) => dayStart + hour * 3_600_000;

function order(id: string, placedAt: number, extra: Partial<OrderRow> = {}): OrderRow {
  return {
    id,
    customer_id: `C-${id}`,
    service: 'WASH_DRY_FOLD',
    placed_at: placedAt,
    load_count: 1,
    total: 22000,
    status: 'PENDING',
    voided_at: null,
    ...extra,
  };
}

function payment(id: number, orderId: string, amount: number, receivedAt: number): PaymentRow {
  return { id, order_id: orderId, amount, channel: 'CASH', received_at: receivedAt };
}

function machine(extra: Partial<MachineRow> = {}): MachineRow {
  return {
    id: 1,
    name: 'Washer 1',
    type: 'WASHER',
    enabled: true,
    sort_order: 0,
    run_minutes: 40,
    run_ends_at: null,
    awaiting_start_at: null,
    run_log_id: null,
    signal_since: null,
    ...extra,
  };
}

function event(id: number, orderId: string | null, atMs: number, extra: Partial<EventRow> = {}): EventRow {
  return {
    id,
    at: atMs,
    machine_id: 1,
    machine_name: 'Washer 1',
    machine_type: 'WASHER',
    order_id: orderId,
    employee_name: 'Ana',
    kind: 'ORDER',
    result: 'ACKED',
    charge: null,
    override_reason: null,
    override_note: null,
    cycle: null,
    run_started_at: null,
    run_ended_at: null,
    checked_at: null,
    checked_by_name: null,
    ...extra,
  };
}

interface Tables {
  orders: OrderRow[];
  payments: PaymentRow[];
  expenses: { id: string; cost: number; incurred_at: number }[];
  machine_unlocks: EventRow[];
  machines: MachineRow[];
  customers: CustomerRow[];
  settings?: SettingRow[];
}

const TIME_COLUMN: Record<string, string> = {
  orders: 'placed_at',
  payments: 'received_at',
  expenses: 'incurred_at',
  machine_unlocks: 'at',
};

/** Answers the queries loadDay makes from in-memory tables, honouring the range and `in` filters. */
function fakeSource(tables: Tables): ShopSource & { inCalls: string[] } {
  const rowsOf = (table: string): Record<string, unknown>[] => (tables as unknown as Record<string, Record<string, unknown>[]>)[table] ?? [];
  const inCalls: string[] = [];
  return {
    inCalls,
    all: async <T,>(table: string, query: string, row: z.ZodType<T>) => {
      const column = TIME_COLUMN[table];
      const from = Number(new RegExp(String.raw`${column}=gte\.(\d+)`).exec(query)?.[1] ?? Number.MIN_SAFE_INTEGER);
      const to = Number(new RegExp(String.raw`${column}=lt\.(\d+)`).exec(query)?.[1] ?? Number.MAX_SAFE_INTEGER);
      return rowsOf(table)
        .filter((r) => column === undefined || ((r[column] as number) >= from && (r[column] as number) < to))
        .map((r) => row.parse(r));
    },
    first: async () => null,
    in: async <T,>(table: string, column: string, keys: readonly (string | number)[], _query: string, row: z.ZodType<T>) => {
      inCalls.push(`${table}.${column}:${[...keys].sort().join(',')}`);
      return rowsOf(table)
        .filter((r) => keys.includes(r[column] as string | number))
        .map((r) => row.parse(r));
    },
  };
}

describe('loadDay', () => {
  const tables: Tables = {
    orders: [
      order('T0001', at(DEC3, 9), { total: 44000, load_count: 2 }),
      order('T0002', at(DEC4, 10)),
      order('T0003', at(DEC4, 11), { voided_at: at(DEC4, 12) }),
    ],
    payments: [
      payment(1, 'T0001', 20000, at(DEC3, 9)),
      payment(2, 'T0001', 24000, at(DEC4, 8)),
      payment(3, 'T0002', 10000, at(DEC4, 10)),
    ],
    expenses: [{ id: 'E1', cost: 5000, incurred_at: at(DEC4, 13) }],
    machine_unlocks: [
      event(10, 'T0001', at(DEC3, 9)),
      event(11, 'T0001', at(DEC4, 9)),
      event(12, null, at(DEC4, 14), { kind: 'NO_ORDER', employee_name: 'NO_ORDER_STARTER' }),
    ],
    machines: [machine()],
    customers: [
      { id: 'C-T0001', name: 'Maria' },
      { id: 'C-T0002', name: 'Jun' },
    ],
  };

  it('counts money on the day it was paid, owed amounts from every payment', async () => {
    const { report, placedOrders } = await loadDay(fakeSource(tables), shopDayRange(DEC4));
    expect(report.figures.revenue).toBe(34000);
    expect(report.figures.revenueFromEarlierOrders).toBe(24000);
    expect(report.figures.expenses).toBe(5000);
    expect(report.figures.orders).toBe(1);
    expect(report.unpaid).toBe(12000);
    expect(placedOrders.map((o) => [o.id, o.customerName, o.balance])).toEqual([
      ['T0003', 'Unknown customer', 22000],
      ['T0002', 'Jun', 12000],
    ]);
  });

  it("numbers an earlier order's load from all of its machine starts", async () => {
    const source = fakeSource(tables);
    const { report } = await loadDay(source, shopDayRange(DEC4));
    const earlier = report.orders.find((o) => o.order.id === 'T0001');
    expect(earlier?.placedToday).toBe(false);
    expect(earlier?.loads.map((l) => l.washer?.at)).toEqual([at(DEC3, 9), at(DEC4, 9)]);
    expect(earlier?.order.balance).toBe(0);
    expect(source.inCalls).toContain('orders.id:T0001');
  });

  it('flags a run without an order in the checks', async () => {
    const { report } = await loadDay(fakeSource(tables), shopDayRange(DEC4));
    expect(report.checks).toContainEqual({ tone: 'danger', text: '1 machine run without an order from the app.' });
  });
});

describe('loadMachineUse', () => {
  const HOUR = 3_600_000;
  const tables: Tables = {
    orders: [],
    payments: [],
    expenses: [],
    customers: [],
    machines: [machine()],
    machine_unlocks: [
      event(1, 'T0001', at(DEC3, 23), { run_started_at: at(DEC3, 23), run_ended_at: at(DEC4, 1) }),
      event(2, 'T0002', at(DEC4, 9), { run_started_at: at(DEC4, 9), run_ended_at: at(DEC4, 10) }),
    ],
  };
  const useOn = async (extra: Partial<Tables>) =>
    machineUseDay({ ...(await loadMachineUse(fakeSource({ ...tables, ...extra }), shopDayRange(DEC4))), now: at(DEC4, 30) });

  it("measures runs with the shop's own opening hours and limit", async () => {
    const hours = DEFAULT_OPENING_HOURS.map(() => ({ open: 9 * 60, close: 12 * 60 }));
    const use = await useOn({
      settings: [
        { key: 'openingHours', value: JSON.stringify(hours) },
        { key: 'idleAlertMinutes', value: '120' },
        { key: 'realTimeSync', value: 'true' },
      ],
    });
    expect(use.machines).toHaveLength(1);
    expect(use.machines[0]).toMatchObject({ runningMs: 2 * HOUR, idleMs: 2 * HOUR });
    expect(use.machines[0].gaps).toEqual([{ start: at(DEC4, 10), end: at(DEC4, 12) }]);
  });

  it("uses the POS's defaults while the tablet has sent no settings", async () => {
    const use = await useOn({});
    expect(use.open).toEqual({ start: at(DEC4, 8), end: at(DEC4, 20) });
    expect(use.machines[0].idleMs).toBe(11 * HOUR);
  });

  it('says so when a setting cannot be read, instead of guessing the hours', async () => {
    await expect(useOn({ settings: [{ key: 'openingHours', value: '[1,2]' }] })).rejects.toThrow('openingHours');
    await expect(useOn({ settings: [{ key: 'openingHours', value: 'oops' }] })).rejects.toThrow('openingHours');
  });
});

describe('toUnpaid', () => {
  it('lists orders that still owe money, oldest first, leaving out voided ones', () => {
    const rows = [
      { ...order('T0005', at(DEC4, 9)), paid: 0, balance: 22000 },
      { ...order('T0004', at(DEC3, 9)), paid: 2000, balance: 20000 },
      { ...order('T0006', at(DEC3, 10), { voided_at: at(DEC3, 11) }), paid: 0, balance: 22000 },
      { ...order('T0007', at(DEC3, 12)), paid: 22000, balance: 0 },
    ];
    const unpaid = toUnpaid(rows, [{ id: 'C-T0004', name: 'Liza' }]);
    expect(unpaid.map((o) => [o.id, o.customerName, o.balance])).toEqual([
      ['T0004', 'Liza', 20000],
      ['T0005', 'Unknown customer', 22000],
    ]);
  });
});

describe('loadDayTotals', () => {
  const DEC2 = shopMidnight(2026, 11, 2);
  const tables: Tables = {
    orders: [
      order('T0001', at(DEC2, 9)),
      order('T0002', at(DEC3, 10)),
      order('T0003', at(DEC4, 11), { voided_at: at(DEC4, 12) }),
      order('T0009', shopMidnight(2026, 10, 30)),
    ],
    payments: [
      payment(1, 'T0001', 22000, at(DEC2, 9)),
      payment(2, 'T0002', 10000, at(DEC3, 10)),
      payment(3, 'T0003', 22000, at(DEC4, 11)),
      payment(4, 'T0009', 5000, at(DEC4, 15)),
    ],
    expenses: [{ id: 'E1', cost: 3000, incurred_at: at(DEC3, 18) }],
    machine_unlocks: [],
    machines: [],
    customers: [],
  };

  it('gives each day its own money, orders and expenses, oldest first, leaving out voided orders', async () => {
    const totals = await loadDayTotals(fakeSource(tables), DEC4, 3);
    expect(totals).toEqual([
      { day: DEC2, collected: 22000, orders: 1, expenses: 0 },
      { day: DEC3, collected: 10000, orders: 1, expenses: 3000 },
      { day: DEC4, collected: 5000, orders: 0, expenses: 0 },
    ]);
  });
});

describe('toOpenOrders', () => {
  it('lists orders ready for pickup and counts the rest that are not done', () => {
    const rows = [
      { ...order('T0001', at(DEC3, 9), { status: 'READY' }), paid: 0, balance: 22000 },
      { ...order('T0002', at(DEC3, 10), { status: 'WASHING' }), paid: 22000, balance: 0 },
      { ...order('T0003', at(DEC4, 9)), paid: 0, balance: 22000 },
      { ...order('T0004', at(DEC4, 10), { status: 'COMPLETED' }), paid: 22000, balance: 0 },
      { ...order('T0005', at(DEC4, 11), { status: 'READY', voided_at: at(DEC4, 12) }), paid: 0, balance: 22000 },
    ];
    const open = toOpenOrders(rows, [{ id: 'C-T0001', name: 'Maria' }]);
    expect(open.ready.map((o) => [o.id, o.customerName])).toEqual([['T0001', 'Maria']]);
    expect(open.inProgress).toBe(2);
  });
});

describe('machineInUse', () => {
  const now = at(DEC4, 12);
  it('is in use while waiting for Start, while its signal is on, or while its countdown runs', () => {
    expect(machineInUse(machine({ awaiting_start_at: now - 1000 }), now)).toBe(true);
    expect(machineInUse(machine({ signal_since: now - 60_000 }), now)).toBe(true);
    expect(machineInUse(machine({ run_ends_at: now + 60_000 }), now)).toBe(true);
  });

  it('is free once its countdown is over', () => {
    expect(machineInUse(machine({ run_ends_at: now - 1 }), now)).toBe(false);
    expect(machineInUse(machine(), now)).toBe(false);
  });
});

describe('machineUse', () => {
  const now = at(DEC4, 12);
  const machines = [
    machine({ id: 1, name: 'Washer 1', run_ends_at: now + 60_000 }),
    machine({ id: 2, name: 'Washer 2' }),
    machine({ id: 3, name: 'Dryer 1', type: 'DRYER', signal_since: now - 60_000 }),
    machine({ id: 4, name: 'Dryer 2', type: 'DRYER', awaiting_start_at: now - 1000 }),
    machine({ id: 5, name: 'Dryer 3', type: 'DRYER' }),
  ];

  it('counts washers and dryers apart', () => {
    const washers = machineUse(machines, 'WASHER', now);
    const dryers = machineUse(machines, 'DRYER', now);
    expect(washers.inUse.map((m) => m.name)).toEqual(['Washer 1']);
    expect(washers.total).toBe(2);
    expect(dryers.inUse.map((m) => m.name)).toEqual(['Dryer 1', 'Dryer 2']);
    expect(dryers.total).toBe(3);
  });
});
