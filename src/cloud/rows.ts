import { z } from 'zod';

/*
 * The cloud rows this app reads, checked where they enter the app. Column names are the POS's
 * (supabase/schema.sql in the POS repo). Each `select` lists only what the screens use.
 */

const machineType = z.enum(['WASHER', 'DRYER']);
const paymentChannel = z.enum(['CASH', 'GCASH']);
const eventKind = z.enum(['ORDER', 'OVERRIDE', 'OVERRIDE_DENIED', 'TEST', 'TOP_UP', 'NO_ORDER']);
const eventResult = z.enum(['PENDING', 'ACKED', 'REJECTED', 'BUSY', 'FAILED', 'TIMEOUT', 'NOT_CONNECTED', 'DENIED', 'NO_SIGNAL']);

export const memberRow = z.object({ role: z.enum(['uploader', 'viewer']) });
export const MEMBER_SELECT = 'select=role';

export const orderRow = z.object({
  id: z.string(),
  customer_id: z.string(),
  service: z.string(),
  placed_at: z.number(),
  load_count: z.number(),
  total: z.number(),
  status: z.string(),
  voided_at: z.number().nullable(),
});
export type OrderRow = z.infer<typeof orderRow>;
export const ORDER_SELECT = 'select=id,customer_id,service,placed_at,load_count,total,status,voided_at';

export const balanceRow = orderRow.extend({ paid: z.number(), balance: z.number() });
export type BalanceRow = z.infer<typeof balanceRow>;
export const BALANCE_SELECT = `${ORDER_SELECT},paid,balance`;

export const paymentRow = z.object({
  id: z.number(),
  order_id: z.string(),
  amount: z.number(),
  channel: paymentChannel,
  received_at: z.number(),
});
export type PaymentRow = z.infer<typeof paymentRow>;
export const PAYMENT_SELECT = 'select=id,order_id,amount,channel,received_at';

export const expenseRow = z.object({ id: z.string(), cost: z.number(), incurred_at: z.number() });
export type ExpenseRow = z.infer<typeof expenseRow>;
export const EXPENSE_SELECT = 'select=id,cost,incurred_at';

export const customerRow = z.object({ id: z.string(), name: z.string() });
export type CustomerRow = z.infer<typeof customerRow>;
export const CUSTOMER_SELECT = 'select=id,name';

export const machineRow = z.object({
  id: z.number(),
  name: z.string(),
  type: machineType,
  enabled: z.boolean(),
  sort_order: z.number(),
  run_minutes: z.number(),
  run_ends_at: z.number().nullable(),
  awaiting_start_at: z.number().nullable(),
  run_log_id: z.number().nullable(),
  signal_since: z.number().nullable(),
});
export type MachineRow = z.infer<typeof machineRow>;
export const MACHINE_SELECT =
  'select=id,name,type,enabled,sort_order,run_minutes,run_ends_at,awaiting_start_at,run_log_id,signal_since';

/** A shop setting; the value is JSON text, checked by whoever reads the setting. */
export const settingRow = z.object({ key: z.string(), value: z.string() });
export type SettingRow = z.infer<typeof settingRow>;
export const SETTING_SELECT = 'select=key,value';

export const eventRow = z.object({
  id: z.number(),
  at: z.number(),
  machine_id: z.number().nullable(),
  machine_name: z.string(),
  machine_type: machineType,
  order_id: z.string().nullable(),
  employee_name: z.string(),
  kind: eventKind,
  result: eventResult,
  charge: z.number().nullable(),
  override_reason: z.string().nullable(),
  override_note: z.string().nullable(),
  cycle: z.string().nullable(),
  run_started_at: z.number().nullable(),
  run_ended_at: z.number().nullable(),
  checked_at: z.number().nullable(),
  checked_by_name: z.string().nullable(),
});
export type EventRow = z.infer<typeof eventRow>;
export const EVENT_SELECT =
  'select=id,at,machine_id,machine_name,machine_type,order_id,employee_name,kind,result,charge,' +
  'override_reason,override_note,cycle,run_started_at,run_ended_at,checked_at,checked_by_name';
