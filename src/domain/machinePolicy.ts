import { CURRENT_SERVICE, DRY_ONLY_SERVICE } from './pricing';

export const MACHINE_TYPES = ['WASHER', 'DRYER'] as const;
export type MachineType = (typeof MACHINE_TYPES)[number];

export const MACHINE_TYPE_LABELS: Record<MachineType, string> = {
  WASHER: 'Washer',
  DRYER: 'Dryer',
};

export interface PolicyOrder {
  id: string;
  service: string;
  loadCount: number;
  status: string;
  voided: boolean;
}

export interface PolicyMachine {
  name: string;
  type: MachineType;
  enabled: boolean;
  assignedOrderId: string | null;
  runOrderId: string | null;
  runEndsAt: number | null;
  /** Real-time sync: when the machine's running signal came on, while it is on. */
  signalSince: number | null;
  /** Real-time sync: coins sent at this time; the machine waits for staff to press Start. */
  awaitingStartAt: number | null;
}

/**
 * In use while it waits for staff to press Start or its running signal is on (real-time sync), or
 * while its countdown has time left.
 */
export function isRunning(
  machine: Pick<PolicyMachine, 'runEndsAt' | 'signalSince' | 'awaitingStartAt'>,
  now: number,
): boolean {
  return (
    machine.awaitingStartAt !== null ||
    machine.signalSince !== null ||
    (machine.runEndsAt !== null && machine.runEndsAt > now)
  );
}

/** Whole minutes the machine has been running by its signal, rounded down. */
export function minutesRunning(machine: Pick<PolicyMachine, 'signalSince'>, now: number): number {
  return machine.signalSince === null ? 0 : Math.max(0, Math.floor((now - machine.signalSince) / 60000));
}

/** How long a logged run went, measured by the machine's running signal (real-time sync). */
export type LoggedRunTime = { state: 'ran' | 'running'; ms: number } | { state: 'end-not-seen' };

/**
 * A log row's run time: finished, still running (only while the machine still points at this row
 * and its signal is on), or started with no end seen (sync switched off, Mark as done, the
 * machine removed). Null when no running signal was seen for the row.
 */
export function loggedRunTime(
  row: { id: number; runStartedAt: number | null; runEndedAt: number | null },
  machine: { runLogId: number | null; signalSince: number | null } | undefined,
  now: number,
): LoggedRunTime | null {
  if (row.runStartedAt === null) return null;
  if (row.runEndedAt !== null) return { state: 'ran', ms: Math.max(0, row.runEndedAt - row.runStartedAt) };
  if (machine?.runLogId === row.id && machine.signalSince !== null) {
    return { state: 'running', ms: Math.max(0, now - row.runStartedAt) };
  }
  return { state: 'end-not-seen' };
}

/** "under 1 min", "12 min", "1 h 5 min". */
export function formatRunLength(ms: number): string {
  const minutes = Math.floor(ms / 60000);
  if (minutes < 1) return 'under 1 min';
  if (minutes < 60) return `${minutes} min`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} h${rest === 0 ? '' : ` ${rest} min`}`;
}

/** Whole minutes left, rounded up, so "1 min" shows until the run really ends. */
export function minutesLeft(machine: Pick<PolicyMachine, 'runEndsAt'>, now: number): number {
  return machine.runEndsAt === null ? 0 : Math.max(0, Math.ceil((machine.runEndsAt - now) / 60000));
}


/**
 * Each load of Wash-Dry-Fold allows one washer start and one dryer start; a dry-only load allows
 * one dryer start and no washer. Orders imported from the old app with other services are history
 * and allow none. Payment is deliberately not a condition: pay-later orders run the same.
 */
export function machineAllowance(order: Pick<PolicyOrder, 'service' | 'loadCount'>, type: MachineType): number {
  if (order.service === CURRENT_SERVICE) return order.loadCount;
  if (order.service === DRY_ONLY_SERVICE) return type === 'DRYER' ? order.loadCount : 0;
  return 0;
}
