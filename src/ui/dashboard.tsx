import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { Children, useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, View, type ViewStyle } from 'react-native';

import type { IconName } from './Button';
import { Text } from './Text';
import { colors, radius, space } from './theme';

export type TileTone = 'accent' | 'success' | 'warning' | 'danger' | 'teal' | 'coral' | 'lime';

/** Each tile is filled with a light tint; its icon sits on white in the strong shade. */
const tileTones: Record<TileTone, { bg: string; fg: string }> = {
  accent: { bg: colors.accentSoft, fg: colors.accent },
  success: { bg: colors.successSoft, fg: colors.success },
  warning: { bg: colors.warningSoft, fg: colors.warning },
  danger: { bg: colors.dangerSoft, fg: colors.danger },
  teal: { bg: colors.tealSoft, fg: colors.teal },
  coral: { bg: colors.coralSoft, fg: colors.coral },
  lime: { bg: colors.limeSoft, fg: colors.lime },
};

const GRID_GAP = space.md;

/**
 * Tiles in two columns on a phone and three on a tablet. A tile left alone on the last row takes
 * the full width rather than leaving a gap beside it.
 */
export function TileGrid({ children }: { children: ReactNode }) {
  const [width, setWidth] = useState(0);
  const columns = width >= 560 ? 3 : 2;
  const tileWidth = width === 0 ? undefined : Math.floor((width - GRID_GAP * (columns - 1)) / columns);
  const tiles = Children.toArray(children);
  const loneLast = tiles.length % columns === 1;
  return (
    <View style={styles.grid} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
      {tiles.map((child, i) => (
        <View
          key={i}
          style={
            tileWidth === undefined
              ? styles.cellUnmeasured
              : { width: loneLast && i === tiles.length - 1 ? width : tileWidth }
          }
        >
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
  pressedStyle,
  children,
}: {
  label: string;
  onPress?: () => void;
  style: (ViewStyle | false)[];
  pressedStyle: ViewStyle;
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
      style={({ pressed }) => [...style, pressed && pressedStyle]}
    >
      {children}
    </Pressable>
  );
}

/**
 * One figure on the dashboard on a light tint of its tone: an icon beside what it is, then the
 * figure and a short note. `alert` marks something the owner should look at now (danger tone).
 */
export function StatTile({
  icon,
  tone = 'accent',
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
      style={[styles.tile, { backgroundColor: (alert ? tileTones.danger : look).bg }]}
      pressedStyle={styles.tilePressed}
    >
      <View style={styles.tileTop}>
        <View style={styles.iconBox}>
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
      pressedStyle={styles.heroPressed}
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
    borderRadius: radius.md,
  },
  tilePressed: { opacity: 0.75 },
  // Room for a two-line label, so figures in neighbouring tiles line up.
  tileTop: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 40 },
  iconBox: {
    width: 32,
    height: 32,
    borderRadius: radius.sm,
    backgroundColor: colors.surface,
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
  heroPressed: { backgroundColor: colors.accentPressed },
  chart: { gap: space.xs },
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: space.sm },
  barSlot: { flex: 1, justifyContent: 'flex-end' },
  bar: { width: '100%', maxWidth: 40, alignSelf: 'center', borderRadius: 3 },
  barLabels: { flexDirection: 'row', gap: space.sm },
  barLabel: { flex: 1, textAlign: 'center' },
});
