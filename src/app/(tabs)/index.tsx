import { router } from 'expo-router';
import { useCallback } from 'react';

import { formatShopDateTime, isSameShopDay, formatShopTime, shopDayRange, startOfShopDay } from '@/domain/dates';
import { formatPeso } from '@/domain/money';
import { countAlerts, loadDay, loadLatestActivity, type ShopSource } from '@/data/shopData';
import { useCloudData } from '@/state/useCloudData';
import { useNow } from '@/state/useNow';
import { Button } from '@/ui/Button';
import { EmptyState, Notice, Panel, Screen, Section, Stat, StatGrid } from '@/ui/layout';
import { LoadState } from '@/ui/LoadState';
import { loadsText, OrderRow } from '@/ui/OrderRow';
import { Text } from '@/ui/Text';

function latestText(latest: number | null, now: number): string {
  if (latest === null) return 'Nothing has been uploaded yet.';
  const when = isSameShopDay(latest, now) ? formatShopTime(latest) : formatShopDateTime(latest);
  return `Latest activity from the tablet: ${when}`;
}

export default function Today() {
  const now = useNow();
  const day = startOfShopDay(now);
  const load = useCallback(
    (source: ShopSource) =>
      Promise.all([loadDay(source, shopDayRange(day)), countAlerts(source), loadLatestActivity(source)]),
    [day],
  );
  const { data, error, loading, refreshing, reload } = useCloudData(`today:${day}`, load);

  if (data === null) {
    return (
      <Screen>
        <LoadState loading={loading} error={error} onRetry={reload} />
      </Screen>
    );
  }
  const [view, alerts, latest] = data;
  const { report } = view;
  const figures = report.figures;

  return (
    <Screen onRefresh={reload} refreshing={refreshing}>
      {error !== null && <Notice tone="danger">{error}</Notice>}
      {alerts > 0 && (
        <Notice tone="danger" action={<Button label="See them" kind="secondary" onPress={() => router.navigate('/machines')} />}>
          <Text>{`${alerts} machine run${alerts === 1 ? '' : 's'} without an order, not yet checked.`}</Text>
        </Notice>
      )}
      <Text variant="caption" tone="muted">
        {latestText(latest, now)}
      </Text>
      {latest === null && (
        <Notice tone="info">
          On the counter tablet, open Manage › Cloud upload and sign in. Sales and machine starts appear here after
          the first upload.
        </Notice>
      )}
      <StatGrid>
        <Stat
          label="Collected today"
          value={formatPeso(figures.revenue)}
          tone="success"
          note={`Cash ${formatPeso(report.cash)} · GCash ${formatPeso(report.gcash)}`}
        />
        <Stat label="Orders" value={String(figures.orders)} note={loadsText(figures.loads)} />
        <Stat label="Still owed today" value={formatPeso(report.unpaid)} tone={report.unpaid > 0 ? 'danger' : 'default'} />
        <Stat label="Expenses" value={formatPeso(figures.expenses)} note={`Net ${formatPeso(figures.net)}`} />
      </StatGrid>
      <Section title="Orders today" description="Newest first. Pull down to refresh.">
        {view.placedOrders.length === 0 ? (
          <EmptyState icon="basket-outline" title="No orders yet today" body="Orders appear here once the tablet uploads them." />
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
