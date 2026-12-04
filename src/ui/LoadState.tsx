import { ActivityIndicator, StyleSheet, View } from 'react-native';

import { Button } from './Button';
import { Notice } from './layout';
import { Text } from './Text';
import { colors, space } from './theme';

/** What a screen shows before its data is there: a spinner, or the error with a way to retry. */
export function LoadState({ loading, error, onRetry }: { loading: boolean; error: string | null; onRetry: () => void }) {
  if (error !== null) {
    return (
      <Notice tone="danger" action={<Button label="Try again" kind="secondary" onPress={onRetry} />}>
        <Text>{error}</Text>
      </Notice>
    );
  }
  if (!loading) return null;
  return (
    <View style={styles.loading}>
      <ActivityIndicator color={colors.accent} />
      <Text tone="muted">Loading from the cloud…</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  loading: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.lg },
});
