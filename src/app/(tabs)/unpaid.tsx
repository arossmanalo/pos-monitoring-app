import { addShopDays, formatShopDate, startOfShopDay } from '@/domain/dates';
import { formatPeso } from '@/domain/money';
import { statusLabel } from '@/domain/statuses';
import { loadUnpaid } from '@/data/shopData';
import { useCloudData } from '@/state/useCloudData';
import { useNow } from '@/state/useNow';
import { StatTile, TileGrid } from '@/ui/dashboard';
import { EmptyState, ListRow, Notice, Panel, Screen, ScreenHeader, Section } from '@/ui/layout';
import { SignOutButton } from '@/ui/SignOutButton';
import { LoadState } from '@/ui/LoadState';
import { loadsText } from '@/ui/OrderRow';
import { Text } from '@/ui/Text';

/** Whole shop days between the order's day and today. */
function daysAgo(placedAt: number, now: number): string {
  const days = Math.round((startOfShopDay(now) - startOfShopDay(placedAt)) / (addShopDays(0, 1)));
  if (days === 0) return 'today';
  return days === 1 ? 'yesterday' : `${days} days ago`;
}

export default function Unpaid() {
  const now = useNow();
  const { data, error, loading, refreshing, reload } = useCloudData('unpaid', loadUnpaid);

  if (data === null) {
    return (
      <Screen>
        <ScreenHeader title="Unpaid" subtitle="Orders that still owe money" right={<SignOutButton />} />
        <LoadState loading={loading} error={error} onRetry={reload} />
      </Screen>
    );
  }
  const owed = data.reduce((sum, order) => sum + order.balance, 0);

  return (
    <Screen onRefresh={reload} refreshing={refreshing}>
      <ScreenHeader title="Unpaid" subtitle="Orders that still owe money" right={<SignOutButton />} />
      {error !== null && <Notice tone="danger">{error}</Notice>}
      <TileGrid>
        <StatTile
          icon="wallet-outline"
          tone="warning"
          label="Owed in total"
          value={formatPeso(owed)}
          valueTone={owed > 0 ? 'danger' : 'default'}
        />
        <StatTile icon="clipboard-alert-outline" tone="accent" label="Unpaid orders" value={String(data.length)} />
        {data.length > 0 && (
          <StatTile
            icon="calendar-clock"
            tone="neutral"
            label="Oldest unpaid"
            value={data[0].id}
            note={`${formatShopDate(data[0].placedAt)}, ${daysAgo(data[0].placedAt, now)}`}
          />
        )}
      </TileGrid>
      <Section title="Unpaid orders" description="Oldest first. Voided orders are left out.">
        {data.length === 0 ? (
          <EmptyState icon="check-circle-outline" title="Nothing is owed" body="Every order that is not voided is fully paid." />
        ) : (
          <Panel>
            {data.map((order, i) => (
              <ListRow
                key={order.id}
                last={i === data.length - 1}
                title={`${order.id} · ${order.customerName}`}
                subtitle={`${formatShopDate(order.placedAt)}, ${daysAgo(order.placedAt, now)} · ${loadsText(order.loadCount)} · ${statusLabel(order.status)}`}
                right={
                  <Text variant="bodyStrong" tone="danger" numeric>
                    {formatPeso(order.balance)}
                  </Text>
                }
                meta={
                  <Text variant="caption" tone="muted" numeric>
                    {`Paid ${formatPeso(order.paid)} of ${formatPeso(order.total)}`}
                  </Text>
                }
              />
            ))}
          </Panel>
        )}
      </Section>
    </Screen>
  );
}
