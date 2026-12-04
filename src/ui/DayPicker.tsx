import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { Pressable, StyleSheet, View } from 'react-native';

import { addShopDays, formatShopDate, isSameShopDay, startOfShopDay } from '@/domain/dates';

import { Button } from './Button';
import { Text } from './Text';
import { colors, MIN_TOUCH, radius, space } from './theme';

function Arrow({ icon, label, onPress, disabled }: { icon: 'chevron-left' | 'chevron-right'; label: string; onPress: () => void; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [styles.arrow, pressed && { backgroundColor: colors.surfaceSunken }, disabled && styles.disabled]}
    >
      <MaterialCommunityIcons name={icon} size={24} color={colors.text} />
    </Pressable>
  );
}

/** One shop day at a time (Manila time), never past today. `day` is the day's start in epoch ms. */
export function DayPicker({ day, now, onChange }: { day: number; now: number; onChange: (day: number) => void }) {
  const today = isSameShopDay(day, now);
  return (
    <View style={styles.row}>
      <Arrow icon="chevron-left" label="Previous day" onPress={() => onChange(addShopDays(day, -1))} />
      <View style={styles.label}>
        <Text variant="bodyStrong" numeric>
          {formatShopDate(day)}
        </Text>
        <Text variant="caption" tone="muted">
          {today ? 'Today' : isSameShopDay(addShopDays(day, 1), now) ? 'Yesterday' : ' '}
        </Text>
      </View>
      <Arrow icon="chevron-right" label="Next day" disabled={today} onPress={() => onChange(addShopDays(day, 1))} />
      {!today && <Button label="Today" kind="quiet" onPress={() => onChange(startOfShopDay(now))} />}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  label: { minWidth: 120, alignItems: 'center' },
  arrow: {
    width: MIN_TOUCH,
    height: MIN_TOUCH,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
  },
  disabled: { opacity: 0.4 },
});
