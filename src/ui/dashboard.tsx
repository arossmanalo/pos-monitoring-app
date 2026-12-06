import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { Children, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

import type { IconName } from './Button';
import { Text } from './Text';
import { colors, MIN_TOUCH, radius, space } from './theme';

export type TileTone = 'accent' | 'success' | 'warning' | 'danger' | 'neutral';

const tileTones: Record<TileTone, { bg: string; fg: string }> = {
  accent: { bg: colors.accentSoft, fg: colors.accent },
  success: { bg: colors.successSoft, fg: colors.success },
  warning: { bg: colors.warningSoft, fg: colors.warning },
  danger: { bg: colors.dangerSoft, fg: colors.danger },
  neutral: { bg: colors.surfaceSunken, fg: colors.textMuted },
};

const GRID_GAP = space.md;

/** Tiles in two columns on a phone, three on a small tablet and four on a wide one. */
export function TileGrid({ children }: { children: ReactNode }) {
  const [width, setWidth] = useState(0);
  const columns = width >= 880 ? 4 : width >= 560 ? 3 : 2;
  const tileWidth = width === 0 ? undefined : Math.floor((width - GRID_GAP * (columns - 1)) / columns);
  return (
    <View style={styles.grid} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      {Children.toArray(children).map((child, i) => (
        <View key={i} style={[styles.cell, tileWidth === undefined ? styles.cellUnmeasured : { width: tileWidth }]}>
          {child}
        </View>
      ))}
    </View>
  );
}

/**
 * One figure on the dashboard: an icon in its tone, what it is, the figure, a short note and an
 * optional small chart. Tapping it opens the screen with the details.
 */
export function StatTile({
  icon,
  tone = 'neutral',
  label,
  value,
  valueTone = 'default',
  note,
  onPress,
  children,
}: {
  icon: IconName;
  tone?: TileTone;
  label: string;
  value: string;
  valueTone?: 'default' | 'success' | 'warning' | 'danger';
  note?: string;
  onPress?: () => void;
  children?: ReactNode;
}) {
  const look = tileTones[tone];
  const body = (
    <>
      <View style={[styles.iconBox, { backgroundColor: look.bg }]}>
        <MaterialCommunityIcons name={icon} size={20} color={look.fg} />
      </View>
      <View style={styles.tileText}>
        <Text variant="label" tone="muted" numberOfLines={2}>
          {label}
        </Text>
        <Text variant="title" tone={valueTone} numeric fit>
          {value}
        </Text>
        {note !== undefined && (
          <Text variant="caption" tone="muted" numberOfLines={2}>
            {note}
          </Text>
        )}
      </View>
      {children !== undefined && <View style={styles.tileChart}>{children}</View>}
    </>
  );
  const a11yLabel = [label, value, note].filter((part) => part !== undefined).join('. ');
  if (onPress === undefined) {
    return (
      <View style={styles.tile} accessible accessibilityLabel={a11yLabel}>
        {body}
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={a11yLabel}
      onPress={onPress}
      style={({ pressed }) => [styles.tile, pressed && styles.tilePressed]}
    >
      {body}
    </Pressable>
  );
}

export interface Bar {
  label: string;
  value: number;
  /** Drawn in the full accent: the bar the chart is about (usually today). */
  highlight?: boolean;
}

/** Plain bars from zero, tallest bar full height. Labels under each bar when given. */
export function BarChart({
  bars,
  height,
  showLabels = false,
  accessibilityLabel,
}: {
  bars: readonly Bar[];
  height: number;
  showLabels?: boolean;
  accessibilityLabel: string;
}) {
  const max = Math.max(0, ...bars.map((bar) => bar.value));
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={accessibilityLabel} style={styles.chart}>
      <View style={[styles.bars, { height }]}>
        {bars.map((bar, i) => (
          <View key={i} style={styles.barSlot}>
            <View
              style={[
                styles.bar,
                {
                  height: max === 0 ? 2 : Math.max(2, Math.round((bar.value / max) * height)),
                  backgroundColor: bar.highlight === true ? colors.accent : colors.accentMuted,
                },
              ]}
            />
          </View>
        ))}
      </View>
      {showLabels && (
        <View style={styles.barLabels}>
          {bars.map((bar, i) => (
            <Text key={i} variant="caption" tone={bar.highlight === true ? 'default' : 'muted'} style={styles.barLabel}>
              {bar.label}
            </Text>
          ))}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GRID_GAP },
  cell: { flexGrow: 0 },
  cellUnmeasured: { width: '47%' },
  tile: {
    flex: 1,
    minHeight: MIN_TOUCH * 3,
    gap: space.md,
    padding: space.lg,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  tilePressed: { backgroundColor: colors.surfaceSunken },
  iconBox: {
    width: 36,
    height: 36,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileText: { gap: 2 },
  tileChart: { marginTop: 'auto' },
  chart: { gap: space.xs },
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: space.xs },
  barSlot: { flex: 1, justifyContent: 'flex-end' },
  bar: { borderTopLeftRadius: 2, borderTopRightRadius: 2 },
  barLabels: { flexDirection: 'row', gap: space.xs },
  barLabel: { flex: 1, textAlign: 'center' },
});
