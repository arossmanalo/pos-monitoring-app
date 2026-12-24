import { eventCounts, type MachineEventKind, type MachineEventResult } from './dailyReport';
import { formatShopTime, inRange, type TimeRange } from './dates';
import { formatRunLength, type MachineType } from './machinePolicy';
import { openRange, type OpeningHours } from './shopHours';

/*
 * How long each machine ran and sat unused on one shop day, from the run times real-time sync
 * writes in the machine log. Time nobody measured is "unknown", never idle: a start with no
 * running signal, or a run whose end was not seen.
 */

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

export interface UseMachine {
  id: number;
  name: string;
  type: MachineType;
  enabled: boolean;
  runMinutes: number;
  runLogId: number | null;
  signalSince: number | null;
  awaitingStartAt: number | null;
}

export interface UseLogRow {
  id: number;
  at: number;
  machineId: number | null;
  machineName: string;
  machineType: MachineType;
  kind: MachineEventKind;
  result: MachineEventResult;
  runStartedAt: number | null;
  runEndedAt: number | null;
}

export interface Stretch extends TimeRange {
  kind: 'running' | 'no-order' | 'unknown';
}

export interface MachineUse {
  key: string;
  name: string;
  type: MachineType;
  stretches: Stretch[];
  /** Every measured minute of the day, inside and outside opening hours. */
  runningMs: number;
  /** Unused time while the shop was open; null for a machine that is switched off or removed. */
  idleMs: number | null;
  /** Unused stretches at least as long as the owner's limit. */
  gaps: TimeRange[];
}

export interface MachineUseDay {
  /** False when no run times were kept that day, so running and idle time are not known. */
  recorded: boolean;
  open: TimeRange | null;
  /** The hours to draw: opening hours, widened to whole hours and to runs outside them. */
  window: TimeRange | null;
  machines: MachineUse[];
}

export interface MachineUseInput {
  /** The shop day. */
  range: TimeRange;
  now: number;
  hours: OpeningHours;
  idleAlertMinutes: number;
  /** Real-time sync is on now, so a day with no runs yet is really idle and not unmeasured. */
  syncOn: boolean;
  machines: readonly UseMachine[];
  log: readonly UseLogRow[];
}

function clip(range: TimeRange, to: TimeRange): TimeRange | null {
  const start = Math.max(range.start, to.start);
  const end = Math.min(range.end, to.end);
  return start < end ? { start, end } : null;
}

/** What is left of `range` once every one of `cuts` is taken out. */
function without(range: TimeRange, cuts: readonly TimeRange[]): TimeRange[] {
  const left: TimeRange[] = [];
  let from = range.start;
  for (const cut of [...cuts].sort((a, b) => a.start - b.start)) {
    if (cut.end <= from || cut.start >= range.end) continue;
    if (cut.start > from) left.push({ start: from, end: cut.start });
    from = Math.max(from, cut.end);
  }
  if (from < range.end) left.push({ start: from, end: range.end });
  return left;
}

const length = (ranges: readonly TimeRange[]) => ranges.reduce((sum, r) => sum + r.end - r.start, 0);

/** Time covered by any of the ranges, counting overlaps once. */
function covered(range: TimeRange, ranges: readonly TimeRange[]): number {
  return range.end - range.start - length(without(range, ranges));
}

/**
 * The time one log row accounts for. An unmeasured run is taken to last the machine's usual run
 * time, or until the machine's next row if that comes sooner.
 */
function stretchOf(row: UseLogRow, next: UseLogRow | undefined, machine: UseMachine | undefined, now: number): Stretch | null {
  if (row.kind === 'TOP_UP' || !eventCounts(row)) return null;
  if (row.runStartedAt !== null) {
    const kind = row.kind === 'NO_ORDER' ? 'no-order' : 'running';
    if (row.runEndedAt !== null) return { kind, start: row.runStartedAt, end: row.runEndedAt };
    if (machine?.runLogId === row.id && machine.signalSince !== null) return { kind, start: row.runStartedAt, end: now };
  } else if (machine?.runLogId === row.id && machine.awaitingStartAt !== null) {
    // Its coins are in but nobody has pressed Start yet, so it is standing still.
    return null;
  }
  const start = row.runStartedAt ?? row.at;
  const usualEnd = start + (machine?.runMinutes ?? 60) * MINUTE;
  return { kind: 'unknown', start, end: Math.min(usualEnd, next?.runStartedAt ?? next?.at ?? usualEnd, now) };
}

export function machineUseDay(input: MachineUseInput): MachineUseDay {
  const { range, now } = input;
  const elapsed = clip(range, { start: range.start, end: now });
  const open = openRange(input.hours, range.start);
  const openSoFar = open && elapsed ? clip(open, elapsed) : null;
  const byId = new Map(input.machines.map((m) => [m.id, m]));

  const rows = new Map<string, UseLogRow[]>();
  for (const row of input.log) {
    if (row.kind === 'TOP_UP' || !eventCounts(row)) continue;
    const key = row.machineId === null ? `name:${row.machineName}` : `id:${row.machineId}`;
    const list = rows.get(key);
    if (list) list.push(row);
    else rows.set(key, [row]);
  }
  const stretchesFor = (key: string, machine: UseMachine | undefined): Stretch[] => {
    const list = [...(rows.get(key) ?? [])].sort((a, b) => a.at - b.at || a.id - b.id);
    return list.flatMap((row, i) => {
      const stretch = stretchOf(row, list[i + 1], machine, now);
      const part = stretch && elapsed ? clip(stretch, elapsed) : null;
      return stretch && part ? [{ ...part, kind: stretch.kind }] : [];
    });
  };

  const machines: MachineUse[] = [];
  const keys = new Set([...input.machines.map((m) => `id:${m.id}`), ...rows.keys()]);
  for (const key of keys) {
    const last = rows.get(key)?.at(-1);
    const machine = key.startsWith('id:') ? byId.get(Number(key.slice(3))) : undefined;
    const stretches = stretchesFor(key, machine);
    const inService = machine?.enabled === true;
    // Machines that are switched off or were removed only show on days they ran.
    if (!inService && stretches.length === 0) continue;
    const measured = stretches.filter((s) => s.kind !== 'unknown');
    const unused = inService && openSoFar ? without(openSoFar, stretches) : [];
    machines.push({
      key,
      name: machine?.name ?? last?.machineName ?? '',
      type: machine?.type ?? last?.machineType ?? 'WASHER',
      stretches,
      runningMs: covered(range, measured),
      idleMs: inService ? length(unused) : null,
      gaps: unused.filter((gap) => gap.end - gap.start >= input.idleAlertMinutes * MINUTE),
    });
  }
  machines.sort((a, b) => (a.type === b.type ? 0 : a.type === 'DRYER' ? -1 : 1) || a.name.localeCompare(b.name, 'en', { numeric: true }));

  const ran = machines.flatMap((m) => m.stretches);
  const recorded = ran.some((s) => s.kind !== 'unknown') || (input.syncOn && inRange(now, range));
  const shown = open ? [open, ...ran] : ran;
  const window =
    shown.length === 0
      ? null
      : {
          start: Math.floor(Math.min(...shown.map((s) => s.start)) / HOUR) * HOUR,
          end: Math.ceil(Math.max(...shown.map((s) => s.end)) / HOUR) * HOUR,
        };
  return { recorded, open, window, machines: recorded ? machines : [] };
}

// ---------- The grid ----------

/** 0 is unused; 1 to 4 is up to a quarter, half, three quarters, and more of the slot. */
export type UseLevel = 0 | 1 | 2 | 3 | 4;

export interface UseCell extends TimeRange {
  state: 'ran' | 'idle' | 'unknown' | 'closed' | 'later';
  level: UseLevel;
  runningMs: number;
  /** Part of this slot was a run the app sent no coins for. */
  noOrder: boolean;
}

/** Quarter hours, or half hours when the day is too long for quarters to be readable. */
export function slotLength(window: TimeRange): number {
  return window.end - window.start <= 14 * HOUR ? 15 * MINUTE : 30 * MINUTE;
}

export function gridCells(
  machine: Pick<MachineUse, 'stretches' | 'idleMs'>,
  day: { window: TimeRange; open: TimeRange | null },
  now: number,
): UseCell[] {
  const slot = slotLength(day.window);
  const cells: UseCell[] = [];
  const measured = machine.stretches.filter((s) => s.kind !== 'unknown');
  for (let start = day.window.start; start < day.window.end; start += slot) {
    const range = { start, end: start + slot };
    const touches = (s: TimeRange) => clip(s, range) !== null;
    const runningMs = covered(range, measured);
    const state =
      runningMs > 0
        ? 'ran'
        : start >= now
          ? 'later'
          : machine.stretches.some(touches)
            ? 'unknown'
            : machine.idleMs === null || !day.open || !touches(day.open)
              ? 'closed'
              : 'idle';
    cells.push({
      ...range,
      state,
      level: runningMs === 0 ? 0 : (Math.min(4, Math.ceil((runningMs / slot) * 4)) as UseLevel),
      runningMs,
      noOrder: machine.stretches.some((s) => s.kind === 'no-order' && touches(s)),
    });
  }
  return cells;
}

// ---------- In words ----------

export interface UseSummary {
  key: string;
  name: string;
  /** "Ran 5 h 10 min · unused 3 h" */
  totals: string;
  /** "Unused 9:00 AM – 11:15 AM (2 h 15 min)", one for each flagged gap. */
  gaps: string[];
}

const lengthText = (ms: number) => (ms === 0 ? '0 min' : formatRunLength(ms));

/** The day's totals and long gaps in words, for the report screen, the printout and the PDF. */
export function describeUse(use: MachineUseDay): UseSummary[] {
  return use.machines.map((machine) => ({
    key: machine.key,
    name: machine.name,
    totals: [
      `Ran ${lengthText(machine.runningMs)}`,
      machine.idleMs === null ? 'not in use now' : `unused ${lengthText(machine.idleMs)}`,
      machine.stretches.some((s) => s.kind === 'unknown') ? 'some runs not measured' : null,
    ]
      .filter(Boolean)
      .join(' · '),
    gaps: machine.gaps.map(
      (gap) => `Unused ${formatShopTime(gap.start)} – ${formatShopTime(gap.end)} (${formatRunLength(gap.end - gap.start)})`,
    ),
  }));
}
