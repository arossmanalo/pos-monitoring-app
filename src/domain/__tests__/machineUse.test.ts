import { shopDayRange, shopMidnight } from '../dates';
import { machineUseDay, slotLength, gridCells, type MachineUseInput, type UseLogRow, type UseMachine } from '../machineUse';
import { DEFAULT_OPENING_HOURS, formatMinuteOfDay, isValidOpeningHours, openRange } from '../shopHours';

const MIN = 60 * 1000;
const HOUR = 60 * MIN;
const midnight = shopMidnight(2026, 11, 23); // a Wednesday
const at = (hour: number, minute = 0) => midnight + hour * HOUR + minute * MIN;

const washer: UseMachine = {
  id: 1, name: 'Washer 1', type: 'WASHER', enabled: true, runMinutes: 40, runLogId: null, signalSince: null, awaitingStartAt: null,
};

let nextId = 1;
function run(start: number | null, end: number | null, extra: Partial<UseLogRow> = {}): UseLogRow {
  return {
    id: nextId++, at: start ?? 0, machineId: 1, machineName: 'Washer 1', machineType: 'WASHER',
    kind: 'ORDER', result: 'ACKED', runStartedAt: start, runEndedAt: end, ...extra,
  };
}

function day(extra: Partial<MachineUseInput>) {
  return machineUseDay({
    range: shopDayRange(midnight), now: at(30), hours: DEFAULT_OPENING_HOURS, idleAlertMinutes: 60, syncOn: true,
    machines: [washer], log: [], ...extra,
  });
}

describe('opening hours', () => {
  it('gives the open hours of the weekday, or null when closed', () => {
    const closedWednesday = DEFAULT_OPENING_HOURS.map((h, i) => (i === 3 ? null : h));
    expect(openRange(DEFAULT_OPENING_HOURS, at(13))).toEqual({ start: at(8), end: at(20) });
    expect(openRange(closedWednesday, at(13))).toBeNull();
  });

  it('refuses hours that end before they start or leave the day', () => {
    const set = (open: number, close: number) => DEFAULT_OPENING_HOURS.map(() => ({ open, close }));
    expect(isValidOpeningHours(set(0, 1440))).toBe(true);
    expect(isValidOpeningHours(set(600, 600))).toBe(false);
    expect(isValidOpeningHours(set(600, 1441))).toBe(false);
    expect(isValidOpeningHours([null])).toBe(false);
    expect([0, 510, 720, 1440].map(formatMinuteOfDay)).toEqual(['12:00 AM', '8:30 AM', '12:00 PM', '12:00 AM']);
  });
});

describe('machine use', () => {
  it('splits opening hours into running and unused time, and flags long gaps', () => {
    const [m] = day({ log: [run(at(8, 30), at(9)), run(at(9, 45), at(19, 30))] }).machines;
    expect(m.runningMs).toBe(30 * MIN + 9 * HOUR + 45 * MIN);
    expect(m.idleMs).toBe(12 * HOUR - m.runningMs);
    expect(m.gaps).toEqual([]);
    const [busy] = day({ log: [run(at(10), at(11))] }).machines;
    expect(busy.gaps).toEqual([{ start: at(8), end: at(10) }, { start: at(11), end: at(20) }]);
  });

  it('flags a gap of exactly the limit', () => {
    const [m] = day({ log: [run(at(9), at(20))] }).machines;
    expect(m.gaps).toEqual([{ start: at(8), end: at(9) }]);
  });

  it('counts a run across midnight on both days, and never as idle outside opening hours', () => {
    const log = [run(at(23, 30), at(24, 30))];
    const [first] = day({ log }).machines;
    const [second] = day({ log, range: shopDayRange(at(25)), now: at(54) }).machines;
    expect(first.runningMs).toBe(30 * MIN);
    expect(second.runningMs).toBe(30 * MIN);
    expect(first.idleMs).toBe(12 * HOUR);
  });

  it('counts a run still going up to now, and no idle time after now', () => {
    const row = run(at(9), null);
    const machine = { ...washer, runLogId: row.id, signalSince: at(9) };
    const [m] = day({ now: at(9, 20), machines: [machine], log: [row] }).machines;
    expect(m.runningMs).toBe(20 * MIN);
    expect(m.idleMs).toBe(HOUR);
  });

  it('treats unmeasured runs as unknown, not idle', () => {
    const noSignal = run(null, null, { at: at(9) });
    const noEnd = run(at(12), null);
    const cutShort = run(null, null, { at: at(14) });
    const [m] = day({ log: [noSignal, noEnd, cutShort, run(at(14, 10), at(15))] }).machines;
    expect(m.stretches.filter((s) => s.kind === 'unknown')).toEqual([
      { kind: 'unknown', start: at(9), end: at(9, 40) },
      { kind: 'unknown', start: at(12), end: at(12, 40) },
      { kind: 'unknown', start: at(14), end: at(14, 10) },
    ]);
    expect(m.runningMs).toBe(50 * MIN);
    expect(m.idleMs).toBe(12 * HOUR - 50 * MIN - 90 * MIN);
  });

  it('ignores starts that sent nothing, top-ups, and a machine still waiting for Start', () => {
    const waiting = run(null, null, { at: at(9) });
    const machine = { ...washer, runLogId: waiting.id, awaitingStartAt: at(9) };
    const log = [run(null, null, { at: at(10), result: 'FAILED' }), run(null, null, { at: at(11), kind: 'TOP_UP' }), waiting];
    const [m] = day({ now: at(12), machines: [machine], log }).machines;
    expect(m.stretches).toEqual([]);
    expect(m.idleMs).toBe(4 * HOUR);
  });

  it('has no figures for a day without run times', () => {
    expect(day({ now: at(48), log: [run(null, null, { at: at(9) })] })).toMatchObject({ recorded: false, machines: [] });
    expect(day({ now: at(9), syncOn: false }).recorded).toBe(false);
    expect(day({ now: at(9), syncOn: true }).recorded).toBe(true);
  });

  it('leaves out switched-off machines unless they ran, and then gives no idle time', () => {
    const off = { ...washer, enabled: false };
    const other = { ...washer, id: 2, name: 'Washer 2' };
    const log = [run(at(9), at(10), { machineId: 2, machineName: 'Washer 2' })];
    expect(day({ machines: [off, other], log }).machines.map((m) => m.name)).toEqual(['Washer 2']);
    expect(day({ machines: [off], log: [run(at(9), at(10))] }).machines[0]).toMatchObject({ runningMs: HOUR, idleMs: null, gaps: [] });
    expect(day({ machines: [], log: [run(at(9), at(10))] }).machines[0]).toMatchObject({ name: 'Washer 1', idleMs: null });
  });

  it('measures runs on a closed day without calling the rest idle', () => {
    const hours = DEFAULT_OPENING_HOURS.map(() => null);
    const use = day({ hours, log: [run(at(9, 10), at(10, 5))] });
    expect(use.window).toEqual({ start: at(9), end: at(11) });
    expect(use.machines[0]).toMatchObject({ idleMs: 0, gaps: [] });
    expect(day({ hours }).window).toBeNull();
  });
});

describe('the grid', () => {
  const cellsFor = (extra: Partial<MachineUseInput>, now = at(30)) => {
    const use = day({ now, ...extra });
    if (!use.window) throw new Error('no window');
    return gridCells(use.machines[0], { window: use.window, open: use.open }, now);
  };
  const cell = (cells: ReturnType<typeof cellsFor>, time: number) => cells.find((c) => c.start === time);

  it('shades each quarter hour by how much of it the machine ran', () => {
    const cells = cellsFor({ log: [run(at(9), at(9, 18)), run(at(10, 6), at(10, 15))] });
    expect(cells).toHaveLength(48);
    expect(cell(cells, at(9))).toMatchObject({ state: 'ran', level: 4 });
    expect(cell(cells, at(9, 15))).toMatchObject({ state: 'ran', level: 1 });
    expect(cell(cells, at(9, 30))).toMatchObject({ state: 'idle', level: 0 });
    expect(cell(cells, at(10))).toMatchObject({ level: 3 });
  });

  it('marks closed, unknown and later slots, and runs without an order', () => {
    const log = [run(at(7), at(7, 30), { kind: 'NO_ORDER' }), run(null, null, { at: at(9) })];
    const cells = cellsFor({ log }, at(12));
    expect(cell(cells, at(7))).toMatchObject({ state: 'ran', noOrder: true });
    expect(cell(cells, at(7, 45))).toMatchObject({ state: 'closed', noOrder: false });
    expect(cell(cells, at(9))).toMatchObject({ state: 'unknown' });
    expect(cell(cells, at(11, 45))).toMatchObject({ state: 'idle' });
    expect(cell(cells, at(12))).toMatchObject({ state: 'later' });
  });

  it('uses half hours for a day longer than 14 hours', () => {
    expect(slotLength({ start: at(6), end: at(20) })).toBe(15 * MIN);
    expect(slotLength({ start: at(0), end: at(24) })).toBe(30 * MIN);
  });
});
