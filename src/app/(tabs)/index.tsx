import { router } from 'expo-router';
import { useCallback } from 'react';
import { StyleSheet, View } from 'react-native';

import {
  formatShopDate,
  formatShopDateTime,
  formatShopTime,
  isSameShopDay,
  shopDayRange,
  startOfShopDay,
} from '@/domain/dates';
import { formatPeso } from '@/domain/money';
import { shopGreeting, shopWeekday } from '@/domain/shopClock';
import {
  countAlerts,
  loadDay,
  loadDayTotals,
  loadLatestActivity,
  loadMachines,
  loadOpenOrders,
  loadUnpaid,
  machineInUse,
  type ShopSource,
} from '@/data/shopData';
import { useCloudData } from '@/state/useCloudData';
import { useNow } from '@/state/useNow';
import { Button } from '@/ui/Button';
import { BarChart, StatTile, TileGrid } from '@/ui/dashboard';
import { EmptyState, ListRow, Notice, Panel, Screen, Section } from '@/ui/layout';
import { LoadState } from '@/ui/LoadState';
import { loadsText, OrderRow } from '@/ui/OrderRow';
import { Text } from '@/ui/Text';
import { space } from '@/ui/theme';

const TREND_DAYS = 7;

function latestText(latest: number | null, now: number): string {
  if (latest === null) return 'Nothing has been uploaded yet.';
  const when = isSameShopDay(latest, now) ? formatShopTime(latest) : formatShopDateTime(latest);
  return `Latest from the tablet: ${when}`;
}

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

export default function Home() {
  const now = useNow();
  const day = startOfShopDay(now);
  const load = useCallback(
    (source: ShopSource) =>
      Promise.all([
        loadDay(source, shopDayRange(day)),
        loadDayTotals(source, day, TREND_DAYS),
        loadUnpaid(source),
        loadOpenOrders(source),
        loadMachines(source),
        countAlerts(source),
        loadLatestActivity(source),
      ]),
    [day],
  );
  const { data, error, loading, refreshing, reload } = useCloudData(`home:${day}`, load);

  const header = (
    <View style={styles.header}>
      <Text variant="title">{`${shopGreeting(now)}!`}</Text>
      <Text tone="muted">{`${shopWeekday(now)}, ${formatShopDate(now)}`}</Text>
      {data !== null && (
        <Text variant="caption" tone="muted">
          {latestText(data[6], now)}
        </Text>
      )}
    </View>
  );

  if (data === null) {
    return (
      <Screen>
        {header}
        <LoadState loading={loading} error={error} onRetry={reload} />
      </Screen>
    );
  }
  const [view, trend, unpaid, open, machines, alerts, latest] = data;
  const { report } = view;
  const figures = report.figures;
  const booked = view.placedOrders.filter((o) => !o.voided).reduce((sum, o) => sum + o.total, 0);
  const owed = unpaid.reduce((sum, o) => sum + o.balance, 0);
  const owedOnReady = open.ready.reduce((sum, o) => sum + o.balance, 0);
  const inUse = machines.filter((m) => machineInUse(m, now));
  const weekCollected = trend.reduce((sum, d) => sum + d.collected, 0);
  const weekOrders = trend.reduce((sum, d) => sum + d.orders, 0);
  const bars = trend.map((d) => ({ label: shopWeekday(d.day), value: d.collected, highlight: d.day === day }));
  const chartLabel = `Collected each day: ${trend
    .map((d) => `${shopWeekday(d.day)} ${formatPeso(d.collected)}`)
    .join(', ')}`;

  return (
    <Screen onRefresh={reload} refreshing={refreshing}>
      {header}
      {error !== null && <Notice tone="danger">{error}</Notice>}
      {alerts > 0 && (
        <Notice
          tone="danger"
          action={<Button label="See them" kind="secondary" onPress={() => router.navigate('/machines')} />}
        >
          <Text>{`${plural(alerts, 'machine run', 'machine runs')} without an order, not yet checked.`}</Text>
        </Notice>
      )}
      {latest === null && (
        <Notice tone="info">
          On the counter tablet, open Manage › Cloud upload and sign in. Sales and machine starts appear here after
          the first upload.
        </Notice>
      )}

      <TileGrid>
        <StatTile
          icon="cash-multiple"
          tone="success"
          label="Collected today"
          value={formatPeso(figures.revenue)}
          note={`Cash ${formatPeso(report.cash)} · GCash ${formatPeso(report.gcash)}`}
          onPress={() => router.navigate('/report')}
        >
          <BarChart bars={bars} height={28} accessibilityLabel={chartLabel} />
        </StatTile>
        <StatTile
          icon="clipboard-text-outline"
          tone="accent"
          label="Orders today"
          value={String(figures.orders)}
          note={`Booked ${formatPeso(booked)} · ${loadsText(figures.loads)}`}
          onPress={() => router.navigate('/report')}
        />
        <StatTile
          icon="wallet-outline"
          tone="warning"
          label="Unpaid balances"
          value={formatPeso(owed)}
          valueTone={owed > 0 ? 'danger' : 'default'}
          note={owed > 0 ? plural(unpaid.length, 'order', 'orders') : 'Nothing is owed'}
          onPress={() => router.navigate('/unpaid')}
        />
        <StatTile
          icon="package-variant-closed"
          tone="success"
          label="Ready for pickup"
          value={String(open.ready.length)}
          note={owedOnReady > 0 ? `${formatPeso(owedOnReady)} still to collect` : 'Waiting for customers'}
        />
        <StatTile
          icon="progress-clock"
          tone="accent"
          label="Not done yet"
          value={String(open.inProgress)}
          note="Pending or washing"
        />
        <StatTile
          icon="washing-machine"
          tone="accent"
          label="Machines in use"
          value={`${inUse.length}/${machines.length}`}
          note={inUse.length === 0 ? 'All free' : inUse.map((m) => m.name).join(', ')}
          onPress={() => router.navigate('/machines')}
        />
        <StatTile
          icon="alert-octagon-outline"
          tone={alerts > 0 ? 'danger' : 'neutral'}
          label="Runs without an order"
          value={String(alerts)}
          valueTone={alerts > 0 ? 'danger' : 'default'}
          note={alerts > 0 ? 'Not yet checked' : 'None to check'}
          onPress={() => router.navigate('/machines')}
        />
        <StatTile
          icon="receipt-text-outline"
          tone="neutral"
          label="Expenses today"
          value={formatPeso(figures.expenses)}
          note={`Net ${formatPeso(figures.net)}`}
          onPress={() => router.navigate('/report')}
        />
      </TileGrid>

      <Section
        title="Last 7 days"
        description={`${formatPeso(weekCollected)} collected · ${plural(weekOrders, 'order', 'orders')}`}
      >
        <Panel style={styles.chartPanel}>
          <BarChart bars={bars} height={120} showLabels accessibilityLabel={chartLabel} />
        </Panel>
      </Section>

      {open.ready.length > 0 && (
        <Section title="Ready for pickup" description="Oldest first.">
          <Panel>
            {open.ready.map((order, i) => (
              <ListRow
                key={order.id}
                last={i === open.ready.length - 1}
                title={`${order.id} · ${order.customerName}`}
                subtitle={`${formatShopDate(order.placedAt)} · ${loadsText(order.loadCount)}`}
                right={
                  <Text variant="bodyStrong" tone={order.balance > 0 ? 'danger' : 'success'} numeric>
                    {order.balance > 0 ? formatPeso(order.balance) : 'Paid'}
                  </Text>
                }
              />
            ))}
          </Panel>
        </Section>
      )}

      <Section title="Orders today" description="Newest first. Pull down to refresh.">
        {view.placedOrders.length === 0 ? (
          <EmptyState
            icon="basket-outline"
            title="No orders yet today"
            body="Orders appear here once the tablet uploads them."
          />
        ) : (
          <Panel>
            {view.placedOrders.map((order, i) => (
              <OrderRow key={order.id} order={order} last={i === view.placedOrders.length - 1} />
            ))}
          </Panel>
        )}
      </Section>
    </Screen>
  );
}

const styles = StyleSheet.create({
  header: { gap: space.xs },
  chartPanel: { padding: space.lg },
});
