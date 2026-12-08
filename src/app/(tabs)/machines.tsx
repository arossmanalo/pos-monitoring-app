import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import type { EventRow, MachineRow } from '@/cloud/rows';
import { formatShopDate, formatShopDateTime, formatShopTime, shopDayRange, startOfShopDay } from '@/domain/dates';
import { formatRunLength, loggedRunTime } from '@/domain/machinePolicy';
import { formatPeso } from '@/domain/money';
import { loadMachineLog, machineUse, machineUseNote, type ShopSource } from '@/data/shopData';
import { useCloudData } from '@/state/useCloudData';
import { useNow } from '@/state/useNow';
import { Badge, StartResultBadge } from '@/ui/Badge';
import { DayPicker } from '@/ui/DayPicker';
import { StatTile, TileGrid } from '@/ui/dashboard';
import { EmptyState, ListRow, Notice, Panel, Screen, ScreenHeader, Section } from '@/ui/layout';
import { SignOutButton } from '@/ui/SignOutButton';
import { LoadState } from '@/ui/LoadState';
import { Text } from '@/ui/Text';
import { space } from '@/ui/theme';

/** The same words the tablet's machine log uses. */
const KIND_LABELS: Record<EventRow['kind'], string> = {
  ORDER: 'Order',
  OVERRIDE: 'Override',
  OVERRIDE_DENIED: 'Override refused',
  TEST: 'Test start',
  TOP_UP: 'Dryer top-up',
  NO_ORDER: 'Ran without an order',
};

/** How long the machine ran, by its running signal; nothing when it was not measured. */
function runTimeText(row: EventRow, machine: MachineRow | undefined, now: number): string | null {
  const time = loggedRunTime(
    { id: row.id, runStartedAt: row.run_started_at, runEndedAt: row.run_ended_at },
    machine === undefined ? undefined : { runLogId: machine.run_log_id, signalSince: machine.signal_since },
    now,
  );
  if (time === null || row.run_started_at === null) return null;
  const from = formatShopTime(row.run_started_at);
  if (time.state === 'running') return `Running for ${formatRunLength(time.ms)}, since ${from}`;
  if (time.state === 'ran') {
    return `Ran ${formatRunLength(time.ms)}, ${from} to ${formatShopTime(row.run_ended_at ?? row.run_started_at)}`;
  }
  return `Started running ${from}; its end was not seen`;
}

function details(row: EventRow, customerName: string | undefined, machine: MachineRow | undefined, now: number): string[] {
  const lines: string[] = [];
  if (row.order_id !== null) lines.push(`Order ${row.order_id}${customerName ? ` · ${customerName}` : ''}`);
  if (row.cycle !== null) lines.push(`Cycle: ${row.cycle}`);
  if (row.charge !== null) lines.push(`Charged ${formatPeso(row.charge)}`);
  if (row.override_reason !== null) lines.push(`Reason: ${row.override_reason}${row.override_note ? ` (${row.override_note})` : ''}`);
  const run = runTimeText(row, machine, now);
  if (run !== null) lines.push(run);
  return lines;
}

function LogRow({ row, last, customerName, machine, now, showDate }: {
  row: EventRow;
  last: boolean;
  customerName: string | undefined;
  machine: MachineRow | undefined;
  now: number;
  showDate: boolean;
}) {
  const noOrder = row.kind === 'NO_ORDER';
  const when = showDate ? formatShopDateTime(row.at) : formatShopTime(row.at);
  const who = noOrder ? 'Started on the machine, not from the app' : row.employee_name;
  return (
    <ListRow
      last={last}
      tone={noOrder && row.checked_at === null ? 'danger' : undefined}
      title={`${row.machine_name} · ${KIND_LABELS[row.kind]}`}
      subtitle={`${when} · ${who}`}
      meta={
        <View style={styles.meta}>
          {details(row, customerName, machine, now).map((line) => (
            <Text key={line} variant="caption" tone="muted">
              {line}
            </Text>
          ))}
          {noOrder && row.checked_at !== null && (
            <Text variant="caption" tone="muted">
              {`Checked by ${row.checked_by_name ?? 'the owner'}, ${formatShopDateTime(row.checked_at)}`}
            </Text>
          )}
        </View>
      }
      right={noOrder ? <Badge label="No order" tone="danger" /> : <StartResultBadge result={row.result} />}
    />
  );
}

export default function Machines() {
  const now = useNow(15_000);
  const [day, setDay] = useState(() => startOfShopDay(Date.now()));
  const load = useCallback((source: ShopSource) => loadMachineLog(source, shopDayRange(day)), [day]);
  const { data, error, loading, refreshing, reload } = useCloudData(`machines:${day}`, load);
  const machineById = new Map((data?.machines ?? []).map((m) => [m.id, m]));
  const machineOf = (row: EventRow) => (row.machine_id === null ? undefined : machineById.get(row.machine_id));
  const inService = (data?.machines ?? [])
    .filter((m) => m.enabled)
    .sort((a, b) => a.sort_order - b.sort_order || a.id - b.id);
  const washers = machineUse(inService, 'WASHER', now);
  const dryers = machineUse(inService, 'DRYER', now);
  const orderStarts = (data?.entries ?? []).filter((e) => e.kind === 'ORDER' && e.result === 'ACKED').length;

  return (
    <Screen onRefresh={reload} refreshing={refreshing}>
      <ScreenHeader title="Machines" subtitle="What ran, and what is running now" right={<SignOutButton />} />
      {data !== null && error !== null && <Notice tone="danger">{error}</Notice>}
      {data !== null && (
        <TileGrid>
          <StatTile
            icon="washing-machine"
            tone="teal"
            label="Washers in use"
            value={`${washers.inUse.length}/${washers.total}`}
            note={machineUseNote(washers)}
          />
          <StatTile
            icon="tumble-dryer"
            tone="accent"
            label="Dryers in use"
            value={`${dryers.inUse.length}/${dryers.total}`}
            note={machineUseNote(dryers)}
          />
          <StatTile
            icon="play-circle-outline"
            tone="success"
            label="Order starts"
            value={String(orderStarts)}
            note={`On ${formatShopDate(day)}`}
          />
          <StatTile
            icon="alert-octagon-outline"
            tone={data.alerts.length > 0 ? 'danger' : 'accent'}
            label="Runs without an order"
            value={String(data.alerts.length)}
            valueTone={data.alerts.length > 0 ? 'danger' : 'default'}
            note={data.alerts.length > 0 ? 'Not yet checked' : 'None to check'}
          />
        </TileGrid>
      )}
      {data !== null && data.alerts.length > 0 && (
        <Section
          title="Runs without an order"
          description="A machine ran that the app did not start. Look into each one, then mark it as checked in the tablet's machine log."
        >
          <Panel>
            {data.alerts.map((row, i) => (
              <LogRow
                key={row.id}
                row={row}
                last={i === data.alerts.length - 1}
                customerName={undefined}
                machine={machineOf(row)}
                now={now}
                showDate
              />
            ))}
          </Panel>
        </Section>
      )}
      <Section title="Machine log" description="Every start, override, test and top-up, newest first.">
        <DayPicker day={day} now={now} onChange={setDay} />
        {data === null ? (
          <LoadState loading={loading} error={error} onRetry={reload} />
        ) : data.entries.length === 0 ? (
          <EmptyState icon="washing-machine" title="No machine activity" body="Nothing was started on this day." />
        ) : (
          <Panel>
            {data.entries.map((row, i) => (
              <LogRow
                key={row.id}
                row={row}
                last={i === data.entries.length - 1}
                customerName={row.order_id === null ? undefined : data.customerNames.get(row.order_id)}
                machine={machineOf(row)}
                now={now}
                showDate={false}
              />
            ))}
          </Panel>
        )}
      </Section>
    </Screen>
  );
}

const styles = StyleSheet.create({
  meta: { gap: 2, marginTop: space.xs },
});
