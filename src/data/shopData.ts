import { z } from 'zod';

import {
  BALANCE_SELECT,
  balanceRow,
  CUSTOMER_SELECT,
  customerRow,
  EVENT_SELECT,
  eventRow,
  EXPENSE_SELECT,
  expenseRow,
  MACHINE_SELECT,
  machineRow,
  ORDER_SELECT,
  orderRow,
  PAYMENT_SELECT,
  paymentRow,
  SETTING_SELECT,
  settingRow,
  type BalanceRow,
  type CustomerRow,
  type EventRow,
  type ExpenseRow,
  type MachineRow,
  type OrderRow,
  type PaymentRow,
  type SettingRow,
} from '@/cloud/rows';
import { CloudError, inList } from '@/cloud/SupabaseReader';
import { buildDailyReport, type DailyReport, type DayMachineEvent, type DayOrder } from '@/domain/dailyReport';
import { addShopDays, shopDayRange, type TimeRange } from '@/domain/dates';
import { isRunning } from '@/domain/machinePolicy';
import type { MachineUseInput } from '@/domain/machineUse';
import type { Centavos } from '@/domain/money';
import { balanceDue } from '@/domain/payments';
import { periodFigures, type ReportData } from '@/domain/reports';
import { DEFAULT_IDLE_ALERT_MINUTES, DEFAULT_OPENING_HOURS, isValidOpeningHours } from '@/domain/shopHours';
import { CLOSED_STATUSES } from '@/domain/statuses';

/** The signed-in account's read access to the cloud tables; the session supplies the token. */
export interface ShopSource {
  all<T>(table: string, query: string, row: z.ZodType<T>): Promise<T[]>;
  first<T>(table: string, query: string, row: z.ZodType<T>): Promise<T | null>;
  in<T>(table: string, column: string, keys: readonly (string | number)[], query: string, row: z.ZodType<T>): Promise<T[]>;
}

const UNKNOWN_CUSTOMER = 'Unknown customer';

/** Runs without an order that nobody has marked as checked on the tablet yet, newest first. */
const UNCHECKED_ALERTS = `${EVENT_SELECT}&kind=eq.NO_ORDER&checked_at=is.null&order=id.desc`;

function between(column: string, range: TimeRange): string {
  return `${column}=gte.${range.start}&${column}=lt.${range.end}`;
}

function uniqueById<T extends { id: string | number }>(...lists: readonly (readonly T[])[]): T[] {
  const byId = new Map<string | number, T>();
  for (const list of lists) for (const item of list) byId.set(item.id, item);
  return [...byId.values()];
}

export function toEvent(row: EventRow): DayMachineEvent {
  return {
    id: row.id,
    at: row.at,
    machineId: row.machine_id,
    machineName: row.machine_name,
    machineType: row.machine_type,
    orderId: row.order_id,
    employeeName: row.employee_name,
    kind: row.kind,
    result: row.result,
    charge: row.charge,
    overrideReason: row.override_reason,
  };
}

export interface DayRows {
  range: TimeRange;
  /** Orders placed in the range, plus every order a payment or machine event in it belongs to. */
  orders: readonly OrderRow[];
  /** Every payment of those orders, whenever it was received, plus the range's own payments. */
  payments: readonly PaymentRow[];
  expenses: readonly ExpenseRow[];
  machines: readonly MachineRow[];
  /** Every machine event of those orders, plus the range's own events. */
  events: readonly EventRow[];
  customers: readonly CustomerRow[];
}

export interface DayView {
  report: DailyReport;
  /** Orders placed in the range, newest first. */
  placedOrders: DayOrder[];
}

/** Turns the cloud rows into the POS's daily report, with amount paid summed from payments. */
export function assembleDay(rows: DayRows): DayView {
  const names = new Map(rows.customers.map((c) => [c.id, c.name]));
  const paidByOrder = new Map<string, number>();
  for (const payment of rows.payments) {
    paidByOrder.set(payment.order_id, (paidByOrder.get(payment.order_id) ?? 0) + payment.amount);
  }
  const orders: DayOrder[] = rows.orders.map((order) => {
    const paid = paidByOrder.get(order.id) ?? 0;
    return {
      id: order.id,
      customerName: names.get(order.customer_id) ?? UNKNOWN_CUSTOMER,
      placedAt: order.placed_at,
      loadCount: order.load_count,
      service: order.service,
      status: order.status,
      total: order.total,
      paid,
      balance: balanceDue(order.total, paid),
      voided: order.voided_at !== null,
    };
  });
  const report = buildDailyReport({
    range: rows.range,
    orders,
    payments: rows.payments.map((p) => ({
      orderId: p.order_id,
      amount: p.amount,
      channel: p.channel,
      receivedAt: p.received_at,
    })),
    expenses: rows.expenses.map((e) => ({ cost: e.cost, incurredAt: e.incurred_at })),
    machines: rows.machines.map((m) => ({ id: m.id, name: m.name, type: m.type })),
    events: [...rows.events].sort((a, b) => a.id - b.id).map(toEvent),
  });
  const placedOrders = orders
    .filter((o) => o.placedAt >= rows.range.start && o.placedAt < rows.range.end)
    .sort((a, b) => b.placedAt - a.placedAt || b.id.localeCompare(a.id));
  return { report, placedOrders };
}

/** Everything one shop day needs, read from the cloud in a few batched requests. */
export async function loadDay(source: ShopSource, range: TimeRange): Promise<DayView> {
  const [placed, dayPayments, expenses, dayEvents, machines] = await Promise.all([
    source.all('orders', `${ORDER_SELECT}&${between('placed_at', range)}&order=id.asc`, orderRow),
    source.all('payments', `${PAYMENT_SELECT}&${between('received_at', range)}&order=id.asc`, paymentRow),
    source.all('expenses', `${EXPENSE_SELECT}&${between('incurred_at', range)}&order=id.asc`, expenseRow),
    source.all('machine_unlocks', `${EVENT_SELECT}&${between('at', range)}&order=id.asc`, eventRow),
    source.all('machines', `${MACHINE_SELECT}&order=id.asc`, machineRow),
  ]);
  const placedIds = new Set(placed.map((o) => o.id));
  const orderIds = new Set<string>(placedIds);
  for (const p of dayPayments) orderIds.add(p.order_id);
  for (const e of dayEvents) if (e.order_id !== null) orderIds.add(e.order_id);
  const ids = [...orderIds];
  const [earlierOrders, orderPayments, orderEvents] = await Promise.all([
    source.in('orders', 'id', ids.filter((id) => !placedIds.has(id)), `${ORDER_SELECT}&order=id.asc`, orderRow),
    source.in('payments', 'order_id', ids, `${PAYMENT_SELECT}&order=id.asc`, paymentRow),
    source.in('machine_unlocks', 'order_id', ids, `${EVENT_SELECT}&order=id.asc`, eventRow),
  ]);
  const orders = [...placed, ...earlierOrders];
  const customers = await source.in(
    'customers',
    'id',
    orders.map((o) => o.customer_id),
    `${CUSTOMER_SELECT}&order=id.asc`,
    customerRow,
  );
  return assembleDay({
    range,
    orders,
    payments: uniqueById(dayPayments, orderPayments),
    expenses,
    machines,
    events: uniqueById(dayEvents, orderEvents),
    customers,
  });
}

/** An order with what has been paid on it and what is still owed, from the `order_balances` view. */
export interface BalanceOrder {
  id: string;
  customerName: string;
  placedAt: number;
  service: string;
  loadCount: number;
  status: string;
  total: number;
  paid: number;
  balance: number;
}

function toBalanceOrders(rows: readonly BalanceRow[], customers: readonly CustomerRow[]): BalanceOrder[] {
  const names = new Map(customers.map((c) => [c.id, c.name]));
  return rows
    .filter((row) => row.voided_at === null)
    .map((row) => ({
      id: row.id,
      customerName: names.get(row.customer_id) ?? UNKNOWN_CUSTOMER,
      placedAt: row.placed_at,
      service: row.service,
      loadCount: row.load_count,
      status: row.status,
      total: row.total,
      paid: row.paid,
      balance: row.balance,
    }))
    .sort((a, b) => a.placedAt - b.placedAt || a.id.localeCompare(b.id));
}

export function toUnpaid(rows: readonly BalanceRow[], customers: readonly CustomerRow[]): BalanceOrder[] {
  return toBalanceOrders(rows, customers).filter((order) => order.balance > 0);
}

async function loadBalances(source: ShopSource, filter: string): Promise<{ rows: BalanceRow[]; customers: CustomerRow[] }> {
  const rows = await source.all(
    'order_balances',
    `${BALANCE_SELECT}&voided_at=is.null&${filter}&order=placed_at.asc,id.asc`,
    balanceRow,
  );
  const customers = await source.in(
    'customers',
    'id',
    rows.map((r) => r.customer_id),
    `${CUSTOMER_SELECT}&order=id.asc`,
    customerRow,
  );
  return { rows, customers };
}

/** Orders that still owe money (not voided), oldest first. */
export async function loadUnpaid(source: ShopSource): Promise<BalanceOrder[]> {
  const { rows, customers } = await loadBalances(source, 'balance=gt.0');
  return toUnpaid(rows, customers);
}

export interface OpenOrders {
  /** Washed and folded, waiting for the customer; oldest first. */
  ready: BalanceOrder[];
  /** Still pending or washing (or in a status the shop added), not yet ready. */
  inProgress: number;
}

export function toOpenOrders(rows: readonly BalanceRow[], customers: readonly CustomerRow[]): OpenOrders {
  const open = toBalanceOrders(rows, customers).filter((order) => !CLOSED_STATUSES.includes(order.status));
  const ready = open.filter((order) => order.status === 'READY');
  return { ready, inProgress: open.length - ready.length };
}

/** Orders not yet completed or audited, whenever they were placed. */
export async function loadOpenOrders(source: ShopSource): Promise<OpenOrders> {
  const { rows, customers } = await loadBalances(source, `status=not.${encodeURIComponent(inList(CLOSED_STATUSES))}`);
  return toOpenOrders(rows, customers);
}

export interface DayTotals {
  /** The day's start (Manila midnight) in epoch ms. */
  day: number;
  collected: Centavos;
  orders: number;
  expenses: Centavos;
}

/**
 * Money collected, orders placed and expenses for each of the `days` shop days ending with the
 * day starting at `lastDay`, oldest first. Same rules as the POS reports: money on the day it
 * was paid, nothing from voided orders.
 */
export async function loadDayTotals(source: ShopSource, lastDay: number, days: number): Promise<DayTotals[]> {
  const first = addShopDays(lastDay, -(days - 1));
  const range = { start: first, end: addShopDays(lastDay, 1) };
  const [placed, payments, expenses] = await Promise.all([
    source.all('orders', `${ORDER_SELECT}&${between('placed_at', range)}&order=id.asc`, orderRow),
    source.all('payments', `${PAYMENT_SELECT}&${between('received_at', range)}&order=id.asc`, paymentRow),
    source.all('expenses', `${EXPENSE_SELECT}&${between('incurred_at', range)}&order=id.asc`, expenseRow),
  ]);
  const placedIds = new Set(placed.map((o) => o.id));
  const earlier = await source.in(
    'orders',
    'id',
    payments.map((p) => p.order_id).filter((id) => !placedIds.has(id)),
    `${ORDER_SELECT}&order=id.asc`,
    orderRow,
  );
  const data: ReportData = {
    orders: [...placed, ...earlier].map((o) => ({
      id: o.id,
      placedAt: o.placed_at,
      loadCount: o.load_count,
      status: o.status,
      voided: o.voided_at !== null,
    })),
    payments: payments.map((p) => ({ orderId: p.order_id, amount: p.amount, receivedAt: p.received_at })),
    expenses: expenses.map((e) => ({ cost: e.cost, incurredAt: e.incurred_at })),
  };
  return Array.from({ length: days }, (_, i) => {
    const dayRange = shopDayRange(addShopDays(first, i));
    const figures = periodFigures(data, dayRange);
    return { day: dayRange.start, collected: figures.revenue, orders: figures.orders, expenses: figures.expenses };
  });
}

/** The machines switched on in the shop, in the order the tablet shows them. */
export async function loadMachines(source: ShopSource): Promise<MachineRow[]> {
  return source.all('machines', `${MACHINE_SELECT}&enabled=is.true&order=sort_order.asc,id.asc`, machineRow);
}

/** In use by the POS's own rule: waiting for Start, running signal on, or countdown left. */
export function machineInUse(machine: MachineRow, now: number): boolean {
  return isRunning(
    { runEndsAt: machine.run_ends_at, signalSince: machine.signal_since, awaitingStartAt: machine.awaiting_start_at },
    now,
  );
}

export interface MachineUse {
  inUse: MachineRow[];
  total: number;
}

/** How many machines of one type are in use, out of those of that type. */
export function machineUse(machines: readonly MachineRow[], type: MachineRow['type'], now: number): MachineUse {
  const ofType = machines.filter((m) => m.type === type);
  return { inUse: ofType.filter((m) => machineInUse(m, now)), total: ofType.length };
}

/** The names of those in use, or that all are free. */
export function machineUseNote(use: MachineUse): string {
  if (use.total === 0) return 'None set up';
  return use.inUse.length === 0 ? 'All free' : use.inUse.map((m) => m.name).join(', ');
}

const openingHours = z
  .array(z.object({ open: z.number(), close: z.number() }).nullable())
  .refine(isValidOpeningHours);

/** One shop setting, or the POS's own default while the tablet has never changed (or sent) it. */
function setting<T>(rows: readonly SettingRow[], key: string, shape: z.ZodType<T>, fallback: T): T {
  const row = rows.find((r) => r.key === key);
  if (row === undefined) return fallback;
  let value: unknown;
  try {
    value = JSON.parse(row.value);
  } catch {
    value = undefined; // Not JSON: refused by the shape below.
  }
  const parsed = shape.safeParse(value);
  if (!parsed.success) {
    throw new CloudError('server', `The shop's ${key} setting is not in the shape this app expects. Update the app.`);
  }
  return parsed.data;
}

/** What the run-time grid is worked out from; the screen adds the time, so a run going on now keeps growing. */
export type MachineUseData = Omit<MachineUseInput, 'now'>;

/** The machines' run times on one shop day, with the opening hours they are judged against. */
export async function loadMachineUse(source: ShopSource, range: TimeRange): Promise<MachineUseData> {
  // The day's rows, the day before's, and any older start whose run reached into this day.
  const reaches = `at=lt.${range.end}&or=(at.gte.${addShopDays(range.start, -1)},run_ended_at.gte.${range.start})`;
  const [log, machines, settings] = await Promise.all([
    source.all('machine_unlocks', `${EVENT_SELECT}&${reaches}&order=id.asc`, eventRow),
    source.all('machines', `${MACHINE_SELECT}&order=id.asc`, machineRow),
    source.in('settings', 'key', ['openingHours', 'idleAlertMinutes', 'realTimeSync'], `${SETTING_SELECT}&order=key.asc`, settingRow),
  ]);
  return {
    range,
    hours: setting(settings, 'openingHours', openingHours, [...DEFAULT_OPENING_HOURS]),
    idleAlertMinutes: setting(settings, 'idleAlertMinutes', z.number().positive(), DEFAULT_IDLE_ALERT_MINUTES),
    syncOn: setting(settings, 'realTimeSync', z.boolean(), false),
    machines: machines.map((m) => ({
      id: m.id,
      name: m.name,
      type: m.type,
      enabled: m.enabled,
      runMinutes: m.run_minutes,
      runLogId: m.run_log_id,
      signalSince: m.signal_since,
      awaitingStartAt: m.awaiting_start_at,
    })),
    log: log.map((row) => ({ ...toEvent(row), runStartedAt: row.run_started_at, runEndedAt: row.run_ended_at })),
  };
}

export interface MachineLog {
  /** Runs without an order that nobody has marked as checked on the tablet yet, newest first. */
  alerts: EventRow[];
  /** The range's machine log, newest first. */
  entries: EventRow[];
  machines: MachineRow[];
  customerNames: Map<string, string>;
}

export async function loadMachineLog(source: ShopSource, range: TimeRange): Promise<MachineLog> {
  const [alerts, entries, machines] = await Promise.all([
    source.all('machine_unlocks', UNCHECKED_ALERTS, eventRow),
    source.all('machine_unlocks', `${EVENT_SELECT}&${between('at', range)}&order=at.desc,id.desc`, eventRow),
    source.all('machines', `${MACHINE_SELECT}&order=id.asc`, machineRow),
  ]);
  const orderIds = entries.map((e) => e.order_id).filter((id): id is string => id !== null);
  const orders = await source.in('orders', 'id', orderIds, `${ORDER_SELECT}&order=id.asc`, orderRow);
  const customers = await source.in(
    'customers',
    'id',
    orders.map((o) => o.customer_id),
    `${CUSTOMER_SELECT}&order=id.asc`,
    customerRow,
  );
  const names = new Map(customers.map((c) => [c.id, c.name]));
  const customerNames = new Map(orders.map((o) => [o.id, names.get(o.customer_id) ?? UNKNOWN_CUSTOMER]));
  return { alerts, entries, machines, customerNames };
}

/** How many runs without an order are still unchecked, for the banner on Today. */
export async function countAlerts(source: ShopSource): Promise<number> {
  const rows = await source.all('machine_unlocks', UNCHECKED_ALERTS, eventRow);
  return rows.length;
}

/**
 * The newest time anything reached the cloud: the last order, payment or machine event. Shows the
 * owner how fresh the figures are, since the tablet uploads only while it is on and online.
 */
export async function loadLatestActivity(source: ShopSource): Promise<number | null> {
  const [order, payment, event] = await Promise.all([
    source.first('orders', `${ORDER_SELECT}&order=placed_at.desc`, orderRow),
    source.first('payments', `${PAYMENT_SELECT}&order=received_at.desc`, paymentRow),
    source.first('machine_unlocks', `${EVENT_SELECT}&order=at.desc`, eventRow),
  ]);
  const times = [order?.placed_at, payment?.received_at, event?.at].filter((t): t is number => t !== undefined);
  return times.length === 0 ? null : Math.max(...times);
}
