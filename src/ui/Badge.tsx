import { StyleSheet, View } from 'react-native';

import type { EventRow } from '@/cloud/rows';

import { Text } from './Text';
import { colors, fonts, radius, space } from './theme';

const badgeTones = {
  neutral: { bg: colors.surfaceSunken, fg: 'default' as const },
  accent: { bg: colors.accentSoft, fg: 'accent' as const },
  success: { bg: colors.successSoft, fg: 'success' as const },
  warning: { bg: colors.warningSoft, fg: 'warning' as const },
  danger: { bg: colors.dangerSoft, fg: 'danger' as const },
};

export type BadgeTone = keyof typeof badgeTones;

export function Badge({ label, tone = 'neutral' }: { label: string; tone?: BadgeTone }) {
  const look = badgeTones[tone];
  return (
    <View style={[styles.badge, { backgroundColor: look.bg }]}>
      <Text variant="caption" tone={look.fg} style={styles.badgeText}>
        {label}
      </Text>
    </View>
  );
}

/** The same words the tablet's machine log uses for each start result. */
const resultLooks: Record<EventRow['result'], { label: string; tone: BadgeTone }> = {
  PENDING: { label: 'No reply yet', tone: 'warning' },
  ACKED: { label: 'Started', tone: 'success' },
  REJECTED: { label: 'Refused', tone: 'danger' },
  BUSY: { label: 'Busy', tone: 'warning' },
  FAILED: { label: 'Not sent', tone: 'danger' },
  TIMEOUT: { label: 'No answer', tone: 'danger' },
  NOT_CONNECTED: { label: 'Offline', tone: 'danger' },
  DENIED: { label: 'Wrong PIN', tone: 'danger' },
  NO_SIGNAL: { label: 'Did not start', tone: 'danger' },
};

export function StartResultBadge({ result }: { result: EventRow['result'] }) {
  const look = resultLooks[result];
  return <Badge label={look.label} tone={look.tone} />;
}

const styles = StyleSheet.create({
  badge: { alignSelf: 'flex-start', borderRadius: radius.sm, paddingHorizontal: space.sm, paddingVertical: 2 },
  badgeText: { fontFamily: fonts.medium },
});
