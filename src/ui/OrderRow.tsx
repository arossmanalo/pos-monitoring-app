import { StyleSheet, View } from 'react-native';

import type { DayOrder } from '@/domain/dailyReport';
import { formatShopTime } from '@/domain/dates';
import { formatPeso } from '@/domain/money';
import { serviceLabel } from '@/domain/pricing';
import { statusLabel } from '@/domain/statuses';

import { Badge } from './Badge';
import { ListRow } from './layout';
import { Text } from './Text';
import { space } from './theme';

export function loadsText(count: number): string {
  return `${count} load${count === 1 ? '' : 's'}`;
}

/** One order of the day: who, what, its status, and what is still owed. */
export function OrderRow({ order, last }: { order: DayOrder; last: boolean }) {
  return (
    <ListRow
      last={last}
      title={`${order.id} · ${order.customerName}`}
      subtitle={`${formatShopTime(order.placedAt)} · ${loadsText(order.loadCount)} · ${serviceLabel(order.service)}`}
      meta={
        <View style={styles.badges}>
          {order.voided ? <Badge label="Voided" tone="danger" /> : <Badge label={statusLabel(order.status)} />}
        </View>
      }
      right={
        <View style={styles.money}>
          <Text variant="bodyStrong" numeric>
            {formatPeso(order.total)}
          </Text>
          {!order.voided && (
            <Text variant="caption" tone={order.balance > 0 ? 'danger' : 'success'} numeric>
              {order.balance > 0 ? `${formatPeso(order.balance)} unpaid` : 'Paid'}
            </Text>
          )}
        </View>
      }
    />
  );
}

const styles = StyleSheet.create({
  badges: { flexDirection: 'row', gap: space.sm, marginTop: space.xs },
  money: { alignItems: 'flex-end' },
});
