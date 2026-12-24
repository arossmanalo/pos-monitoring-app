import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

import { formatShopTime, shopHour, type TimeRange } from '@/domain/dates';
import { formatRunLength } from '@/domain/machinePolicy';
import { describeUse, gridCells, slotLength, type MachineUseDay, type UseCell } from '@/domain/machineUse';

import { Notice, Panel } from './layout';
import { Text } from './Text';
import { colors, runTimeLevels, space, type } from './theme';

const HOUR = 60 * 60 * 1000;
const GAP = 3;
const MIN_CELL = 12;
const MAX_CELL = 24;
const NAME_WIDTH = 88;
/** An hour label needs this much room; hours narrower than it are labelled every second one. */
const HOUR_LABEL = 48;

function cellStyle(cell: UseCell): StyleProp<ViewStyle> {
  if (cell.state === 'closed' || cell.state === 'later') return styles.outline;
  if (cell.state === 'unknown') return styles.unknown;
  return [{ backgroundColor: runTimeLevels[cell.level] }, cell.noOrder && styles.noOrder];
}

function cellText(name: string, cell: UseCell): string {
  const time = `${name}, ${formatShopTime(cell.start)} – ${formatShopTime(cell.end)}`;
  if (cell.state === 'ran') {
    return `${time}: ran ${formatRunLength(cell.runningMs)}${cell.noOrder ? ', without an order' : ''}`;
  }
  const words = { idle: 'unused', unknown: 'not measured', closed: 'outside opening hours', later: 'still to come' };
  return `${time}: ${words[cell.state]}`;
}

/**
 * The day's machine run time as a contribution-style grid: a row for each machine, the time of day
 * across the top, and a darker square the longer the machine ran in it. Tap a square to read it.
 */
export function MachineUseGrid({ use, now }: { use: MachineUseDay; now: number }) {
  if (!use.recorded) {
    return (
      <Notice tone="info">
        No run times for this day. The tablet records them while Real-time sync is on (Manage › Machines there).
      </Notice>
    );
  }
  const summaries = describeUse(use);
  return (
    <Panel>
      {use.window && use.machines.length > 0 && <Grid use={use} window={use.window} now={now} />}
      <View style={styles.summaries}>
        {summaries.map((summary) => (
          <View key={summary.key} style={styles.summary}>
            <Text variant="bodyStrong">{summary.name}</Text>
            <Text variant="label" numeric>
              {summary.totals}
            </Text>
            {summary.gaps.map((gap) => (
              <Text key={gap} variant="caption" tone="muted" numeric>
                {gap}
              </Text>
            ))}
          </View>
        ))}
      </View>
    </Panel>
  );
}

function Grid({ use, window, now }: { use: MachineUseDay; window: TimeRange; now: number }) {
  const [width, setWidth] = useState(0);
  const [picked, setPicked] = useState<{ key: string; index: number } | null>(null);
  const columns = Math.round((window.end - window.start) / slotLength(window));
  const fit = Math.floor((width - NAME_WIDTH) / columns) - GAP;
  const cell = Math.min(MAX_CELL, Math.max(MIN_CELL, fit));
  const pitch = cell + GAP;
  // Never shorter than the machine's name beside it.
  const rowHeight = Math.max(pitch, type.caption.lineHeight);
  const hourWidth = (pitch * HOUR) / slotLength(window);
  const hourStep = hourWidth >= HOUR_LABEL ? 1 : 2;
  const hours = Array.from({ length: (window.end - window.start) / HOUR }, (_, i) => i).filter((i) => i % hourStep === 0);
  const rows = use.machines.map((machine) => ({ machine, cells: gridCells(machine, { window, open: use.open }, now) }));
  const pickedRow = rows.find((row) => row.machine.key === picked?.key);
  const pickedCell = picked ? pickedRow?.cells[picked.index] : undefined;

  return (
    <View style={styles.wrap} onLayout={(event) => setWidth(event.nativeEvent.layout.width - 2 * space.lg)}>
      {width > 0 && (
        <View style={styles.columns}>
          <View style={styles.names}>
            <View style={styles.header} />
            {rows.map(({ machine }) => (
              <View key={machine.key} style={[styles.name, { height: rowHeight }]}>
                <Text variant="caption" numberOfLines={1}>
                  {machine.name}
                </Text>
              </View>
            ))}
          </View>
          <ScrollView horizontal showsHorizontalScrollIndicator={fit < MIN_CELL}>
            <View>
              <View style={[styles.header, { width: columns * pitch }]}>
                {hours.map((i) => (
                  <Text key={i} variant="caption" tone="muted" style={[styles.hour, { left: i * hourWidth }]}>
                    {hourLabel(window.start + i * HOUR)}
                  </Text>
                ))}
              </View>
              {rows.map(({ machine, cells }) => (
                <Pressable
                  key={machine.key}
                  accessibilityRole="button"
                  accessibilityLabel={`${machine.name}, run time by time of day`}
                  onPress={(event) => {
                    const index = Math.floor(event.nativeEvent.locationX / pitch);
                    if (index >= 0 && index < cells.length) setPicked({ key: machine.key, index });
                  }}
                  style={[styles.row, { height: rowHeight }]}
                >
                  {cells.map((c, index) => (
                    <View
                      key={c.start}
                      pointerEvents="none"
                      style={[
                        styles.cell,
                        { width: cell, height: cell },
                        cellStyle(c),
                        picked?.key === machine.key && picked.index === index && styles.picked,
                      ]}
                    />
                  ))}
                </Pressable>
              ))}
            </View>
          </ScrollView>
        </View>
      )}
      <View style={styles.footer}>
        <Text variant="caption" tone={pickedCell ? 'default' : 'muted'} style={styles.flex}>
          {pickedCell && pickedRow ? cellText(pickedRow.machine.name, pickedCell) : 'Tap a square to see its time.'}
        </Text>
        <Legend rows={rows} />
      </View>
    </View>
  );
}

/** "8 AM" */
function hourLabel(ms: number): string {
  const hour = shopHour(ms);
  return `${hour % 12 === 0 ? 12 : hour % 12} ${hour < 12 ? 'AM' : 'PM'}`;
}

/** Less to more, plus the special squares that appear on this day. */
function Legend({ rows }: { rows: readonly { cells: readonly UseCell[] }[] }) {
  const cells = rows.flatMap((row) => row.cells);
  return (
    <View style={styles.legend}>
      {cells.some((c) => c.noOrder) && <Key label="No order" style={[{ backgroundColor: runTimeLevels[4] }, styles.noOrder]} />}
      {cells.some((c) => c.state === 'unknown') && <Key label="Not measured" style={styles.unknown} />}
      <View style={styles.key}>
        <Text variant="caption" tone="muted">
          Less
        </Text>
        {runTimeLevels.map((color) => (
          <View key={color} style={[styles.legendCell, { backgroundColor: color }]} />
        ))}
        <Text variant="caption" tone="muted">
          More
        </Text>
      </View>
    </View>
  );
}

function Key({ label, style }: { label: string; style: StyleProp<ViewStyle> }) {
  return (
    <View style={styles.key}>
      <View style={[styles.legendCell, style]} />
      <Text variant="caption" tone="muted">
        {label}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, minWidth: 220 },
  wrap: { padding: space.lg, gap: space.md },
  columns: { flexDirection: 'row' },
  names: { width: NAME_WIDTH },
  name: { justifyContent: 'center', paddingRight: space.sm },
  header: { height: 22 },
  hour: { position: 'absolute', top: 0 },
  row: { flexDirection: 'row', alignItems: 'center' },
  cell: { marginRight: GAP, borderRadius: 3 },
  outline: { borderWidth: 1, borderColor: colors.surfaceSunken },
  unknown: { borderWidth: 1, borderStyle: 'dashed', borderColor: colors.textMuted },
  noOrder: { borderWidth: 2, borderColor: colors.danger },
  picked: { borderWidth: 2, borderColor: colors.text },
  summaries: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: space.lg,
    padding: space.lg,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  summary: { flexGrow: 1, flexBasis: '45%', minWidth: 260 },
  footer: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: space.md },
  legend: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: space.lg, rowGap: space.xs },
  key: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  legendCell: { width: 14, height: 14, borderRadius: 3 },
});
