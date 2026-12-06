import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { Children, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View, type ViewStyle } from 'react-native';

import type { IconName } from './Button';
import { Text } from './Text';
import { colors, radius, space } from './theme';

export type TileTone = 'accent' | 'success' | 'warning' | 'danger' | 'neutral';

const tileTones: Record<TileTone, { bg: string; fg: string }> = {
  accent: { bg: colors.accentSoft, fg: colors.accent },
  success: { bg: colors.successSoft, fg: colors.success },
  warning: { bg: colors.warningSoft, fg: colors.warning },
  danger: { bg: colors.dangerSoft, fg: colors.danger },
  neutral: { bg: colors.surfaceSunken, fg: colors.textMuted },
};

const GRID_GAP = space.md;

/** Tiles in two columns on a phone and three on a tablet (dashboards here have three or six). */
export function TileGrid({ children }: { children: ReactNode }) {
  const [width, setWidth] = useState(0);
  const columns = width >= 560 ? 3 : 2;
  const tileWidth = width === 0 ? undefined : Math.floor((width - GRID_GAP * (columns - 1)) / columns);
  return (
    <View style={styles.grid} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      {Children.toArray(children).map((child, i) => (
        <View key={i} style={tileWidth === undefined ? styles.cellUnmeasured : { width: tileWidth }}>
          {child}
        </View>
      ))}
    </View>
  );
}

/** A View, or a Pressable that darkens while pressed when there is somewhere to go. */
function Tappable({
  label,
  onPress,
  style,
  pressedColor,
  children,
}: {
  label: string;
  onPress?: () => void;
  style: (ViewStyle | false)[];
  pressedColor: string;
  children: ReactNode;
}) {
  if (onPress === undefined) {
    return (
      <View style={style} accessible accessibilityLabel={label}>
        {children}
      </View>
    );
  }
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={({ pressed }) => [...style, pressed && { backgroundColor: pressedColor }]}
    >
      {children}
    </Pressable>
  );
}

/**
 * One figure on the dashboard: an icon in its tone beside what it is, then the figure and a short
 * note. `alert` tints the whole tile for something the owner should look at now.
 */
export function StatTile({
  icon,
  tone = 'neutral',
  label,
  value,
  valueTone = 'default',
  note,
  alert = false,
  onPress,
}: {
  icon: IconName;
  tone?: TileTone;
  label: string;
  value: string;
  valueTone?: 'default' | 'success' | 'warning' | 'danger';
  note?: string;
  alert?: boolean;
  onPress?: () => void;
}) {
  const look = tileTones[tone];
  return (
    <Tappable
      label={[label, value, note].filter((part) => part !== undefined).join('. ')}
      onPress={onPress}
      style={[styles.tile, alert && styles.tileAlert]}
      pressedColor={colors.surfaceSunken}
    >
      <View style={styles.tileTop}>
        <View style={[styles.iconBox, { backgroundColor: alert ? colors.surface : look.bg }]}>
          <MaterialCommunityIcons name={icon} size={18} color={look.fg} />
        </View>
        <Text variant="label" tone="muted" numberOfLines={2} style={styles.flex}>
          {label}
        </Text>
      </View>
      <View style={styles.tileText}>
        <Text variant="title" tone={valueTone} numeric fit>
          {value}
        </Text>
        {note !== undefined && (
          <Text variant="caption" tone="muted" numberOfLines={2}>
            {note}
          </Text>
        )}
      </View>
    </Tappable>
  );
}

export interface Bar {
  label: string;
  value: number;
  /** Drawn brighter: the bar the chart is about (usually today). */
  highlight?: boolean;
}

/** Plain bars from zero, tallest bar full height, a label under each, drawn for the blue card. */
export function BarChart({
  bars,
  height,
  accessibilityLabel,
}: {
  bars: readonly Bar[];
  height: number;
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
                  height: max === 0 ? 3 : Math.max(3, Math.round((bar.value / max) * height)),
                  backgroundColor: bar.highlight === true ? colors.textOnAccent : colors.onAccentBar,
                },
              ]}
            />
          </View>
        ))}
      </View>
      <View style={styles.barLabels}>
        {bars.map((bar, i) => (
          <Text
            key={i}
            variant="caption"
            tone={bar.highlight === true ? 'onAccent' : 'onAccentMuted'}
            style={styles.barLabel}
          >
            {bar.label}
          </Text>
        ))}
      </View>
    </View>
  );
}

/** The one figure that matters most, on the accent colour, with its recent trend under it. */
export function HeroCard({
  label,
  value,
  note,
  footnote,
  onPress,
  children,
}: {
  label: string;
  value: string;
  note: string;
  footnote?: string;
  onPress?: () => void;
  children?: ReactNode;
}) {
  return (
    <Tappable
      label={`${label}. ${value}. ${note}`}
      onPress={onPress}
      style={[styles.hero]}
      pressedColor={colors.accentPressed}
    >
      <View style={styles.tileText}>
        <Text variant="label" tone="onAccentMuted">
          {label}
        </Text>
        <Text variant="figure" tone="onAccent" numeric fit>
          {value}
        </Text>
        <Text tone="onAccentMuted">{note}</Text>
      </View>
      {children}
      {footnote !== undefined && (
        <Text variant="caption" tone="onAccentMuted">
          {footnote}
        </Text>
      )}
    </Tappable>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: GRID_GAP },
  cellUnmeasured: { width: '47%' },
  tile: {
    flexGrow: 1,
    gap: space.md,
    padding: space.lg,
    backgroundColor: colors.surface,
    borderRadius: radius.md,
  },
  tileAlert: { backgroundColor: colors.dangerSoft },
  // Room for a two-line label, so figures in neighbouring tiles line up.
  tileTop: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 40 },
  iconBox: {
    width: 32,
    height: 32,
    borderRadius: radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileText: { gap: 2 },
  hero: {
    gap: space.lg,
    padding: space.xl,
    backgroundColor: colors.accent,
    borderRadius: radius.md,
  },
  chart: { gap: space.xs },
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: space.sm },
  barSlot: { flex: 1, justifyContent: 'flex-end' },
  bar: { width: '100%', maxWidth: 40, alignSelf: 'center', borderRadius: 3 },
  barLabels: { flexDirection: 'row', gap: space.sm },
  barLabel: { flex: 1, textAlign: 'center' },
});
