import type { z } from 'zod';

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
  type BalanceRow,
  type CustomerRow,
  type EventRow,
  type ExpenseRow,
  type MachineRow,
  type OrderRow,
  type PaymentRow,
} from '@/cloud/rows';
import { buildDailyReport, type DailyReport, type DayMachineEvent, type DayOrder } from '@/domain/dailyReport';
import type { TimeRange } from '@/domain/dates';
import { balanceDue } from '@/domain/payments';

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

export interface UnpaidOrder {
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

export function toUnpaid(rows: readonly BalanceRow[], customers: readonly CustomerRow[]): UnpaidOrder[] {
  const names = new Map(customers.map((c) => [c.id, c.name]));
  return rows
    .filter((row) => row.voided_at === null && row.balance > 0)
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

/** Orders that still owe money (not voided), oldest first. */
export async function loadUnpaid(source: ShopSource): Promise<UnpaidOrder[]> {
  const rows = await source.all(
    'order_balances',
    `${BALANCE_SELECT}&voided_at=is.null&balance=gt.0&order=placed_at.asc,id.asc`,
    balanceRow,
  );
  const customers = await source.in(
    'customers',
    'id',
    rows.map((r) => r.customer_id),
    `${CUSTOMER_SELECT}&order=id.asc`,
    customerRow,
  );
  return toUnpaid(rows, customers);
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
