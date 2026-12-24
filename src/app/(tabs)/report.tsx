import { useCallback, useState } from 'react';
import { StyleSheet, View } from 'react-native';

import { describeRun, type DayCheck, type MachineDay } from '@/domain/dailyReport';
import { shopDayRange, startOfShopDay } from '@/domain/dates';
import { MACHINE_TYPE_LABELS } from '@/domain/machinePolicy';
import { machineUseDay } from '@/domain/machineUse';
import { formatPeso } from '@/domain/money';
import { loadDay, loadMachineUse, type MachineUseData, type ShopSource } from '@/data/shopData';
import { useCloudData, type CloudData } from '@/state/useCloudData';
import { useNow } from '@/state/useNow';
import { Badge } from '@/ui/Badge';
import { DayPicker } from '@/ui/DayPicker';
import { StatTile, TileGrid } from '@/ui/dashboard';
import { EmptyState, ListRow, Notice, Panel, Screen, ScreenHeader, Section } from '@/ui/layout';
import { SignOutButton } from '@/ui/SignOutButton';
import { LoadState } from '@/ui/LoadState';
import { MachineUseGrid } from '@/ui/MachineUseGrid';
import { loadsText } from '@/ui/OrderRow';
import { Text } from '@/ui/Text';
import { space } from '@/ui/theme';

const checkTones: Record<DayCheck['tone'], 'success' | 'warning' | 'danger'> = {
  ok: 'success',
  warning: 'warning',
  danger: 'danger',
};

function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

function machineSummary(machine: MachineDay): string {
  const parts = [count(machine.orderStarts, 'order start', 'order starts')];
  if (machine.topUps > 0) parts.push(count(machine.topUps, 'top-up', 'top-ups'));
  if (machine.overrides > 0) parts.push(count(machine.overrides, 'override', 'overrides'));
  if (machine.tests > 0) parts.push(count(machine.tests, 'test', 'tests'));
  return parts.join(' · ');
}

export default function DailyReportScreen() {
  const now = useNow();
  const [day, setDay] = useState(() => startOfShopDay(Date.now()));
  const load = useCallback((source: ShopSource) => loadDay(source, shopDayRange(day)), [day]);
  const { data, error, loading, refreshing, reload } = useCloudData(`report:${day}`, load);
  // Loaded apart from the report, so the money and orders still show when this cannot be read.
  const loadRunTime = useCallback((source: ShopSource) => loadMachineUse(source, shopDayRange(day)), [day]);
  const runTime = useCloudData(`run-time:${day}`, loadRunTime);
  const reloadAll = () => {
    reload();
    runTime.reload();
  };
  const report = data?.report;

  return (
    <Screen onRefresh={reloadAll} refreshing={refreshing || runTime.refreshing}>
      <ScreenHeader title="Daily report" subtitle="One day's money, orders and machine starts" right={<SignOutButton />} />
      <DayPicker day={day} now={now} onChange={setDay} />
      {report === undefined ? (
        <LoadState loading={loading} error={error} onRetry={reload} />
      ) : (
        <>
          {error !== null && <Notice tone="danger">{error}</Notice>}
          <TileGrid>
            <StatTile
              icon="cash-multiple"
              tone="success"
              label="Collected"
              value={formatPeso(report.figures.revenue)}
              note={`Cash ${formatPeso(report.cash)} · GCash ${formatPeso(report.gcash)}`}
            />
            <StatTile icon="receipt-text-outline" tone="lime" label="Expenses" value={formatPeso(report.figures.expenses)} />
            <StatTile
              icon="scale-balance"
              tone="accent"
              label="Net"
              value={formatPeso(report.figures.net)}
              valueTone={report.figures.net < 0 ? 'danger' : 'default'}
              note="Collected minus expenses"
            />
            <StatTile
              icon="clipboard-text-outline"
              tone="teal"
              label="Orders"
              value={String(report.figures.orders)}
              note={`${loadsText(report.figures.loads)}${report.voidedOrders > 0 ? ` · ${report.voidedOrders} voided` : ''}`}
            />
            <StatTile
              icon="wallet-outline"
              tone="warning"
              label="Still owed"
              value={formatPeso(report.unpaid)}
              valueTone={report.unpaid > 0 ? 'danger' : 'default'}
              note="On this day's orders"
            />
            <StatTile
              icon="tumble-dryer"
              tone="coral"
              label="Dryer top-ups"
              value={formatPeso(report.topUps.amount)}
              note={count(report.topUps.count, 'top-up', 'top-ups')}
            />
          </TileGrid>
          {report.figures.revenueFromEarlierOrders > 0 && (
            <Text variant="caption" tone="muted">
              {`${formatPeso(report.figures.revenueFromEarlierOrders)} of the money collected paid for orders from earlier days.`}
            </Text>
          )}

          <Section title="Checks" description="Every load sold should show one washer and one dryer start.">
            <View style={styles.stack}>
              {report.checks.map((check, i) => (
                <Notice key={`${i}:${check.text}`} tone={checkTones[check.tone]}>
                  {check.text}
                </Notice>
              ))}
            </View>
          </Section>

          <MachineRunTime runTime={runTime} now={now} />

          <Section title="Orders and their loads">
            {report.orders.length === 0 ? (
              <EmptyState icon="basket-outline" title="No orders" body="No orders were placed or run on this day." />
            ) : (
              <Panel>
                {report.orders.map((entry, i) => (
                  <ListRow
                    key={entry.order.id}
                    last={i === report.orders.length - 1}
                    title={`${entry.order.id} · ${entry.order.customerName}`}
                    subtitle={`${loadsText(entry.order.loadCount)} · ${formatPeso(entry.order.total)}${entry.order.balance > 0 && !entry.order.voided ? ` · ${formatPeso(entry.order.balance)} unpaid` : ''}`}
                    right={
                      entry.order.voided ? (
                        <Badge label="Voided" tone="danger" />
                      ) : entry.placedToday ? undefined : (
                        <Badge label="Earlier order" />
                      )
                    }
                    meta={
                      <View style={styles.loads}>
                        {entry.loads.map((loadRow) => (
                          <Text key={loadRow.number} variant="caption" tone="muted">
                            {`Load ${loadRow.number}: washer ${describeRun(loadRow.washer)}; dryer ${describeRun(loadRow.dryer)}`}
                          </Text>
                        ))}
                        {entry.overrides.map((run, n) => (
                          <Text key={`override-${n}`} variant="caption" tone="warning">
                            {`Override: ${describeRun(run)}`}
                          </Text>
                        ))}
                      </View>
                    }
                  />
                ))}
              </Panel>
            )}
          </Section>

          <Section title="Machines">
            <Panel>
              {report.machines.map((machine, i) => (
                <ListRow
                  key={`${machine.type}:${machine.name}`}
                  last={i === report.machines.length - 1}
                  title={machine.name}
                  subtitle={`${MACHINE_TYPE_LABELS[machine.type]} · ${machineSummary(machine)}`}
                  right={
                    machine.entries.some((e) => e.kind === 'NO_ORDER') ? <Badge label="Ran without an order" tone="danger" /> : undefined
                  }
                />
              ))}
            </Panel>
          </Section>
        </>
      )}
    </Screen>
  );
}

function MachineRunTime({ runTime, now }: { runTime: CloudData<MachineUseData>; now: number }) {
  const { data, error, loading, reload } = runTime;
  return (
    <Section
      title="Machine run time"
      description="Each square is part of the day; the darker it is, the longer the machine ran."
    >
      {data === null ? (
        <LoadState loading={loading} error={error} onRetry={reload} />
      ) : (
        <>
          {error !== null && <Notice tone="danger">{error}</Notice>}
          <MachineUseGrid use={machineUseDay({ ...data, now })} now={now} />
        </>
      )}
    </Section>
  );
}

const styles = StyleSheet.create({
  stack: { gap: space.sm },
  loads: { gap: 2, marginTop: space.xs },
});
