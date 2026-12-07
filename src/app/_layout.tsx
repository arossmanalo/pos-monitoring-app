import {
  IBMPlexSans_400Regular,
  IBMPlexSans_500Medium,
  IBMPlexSans_600SemiBold,
  useFonts,
} from '@expo-google-fonts/ibm-plex-sans';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { AccountProvider, useAccount } from '@/state/account';
import { LiveProvider } from '@/state/live';
import { Button } from '@/ui/Button';
import { Text } from '@/ui/Text';
import { colors, space } from '@/ui/theme';

/** Holds the app back until the saved sign-in is checked, so no screen flashes the wrong state. */
function Gate() {
  const { state, retry } = useAccount();
  if (state.status === 'not-set-up') {
    return (
      <View style={styles.center}>
        <Text variant="heading">This app is not set up yet</Text>
        <Text tone="muted">
          It was built without the shop&apos;s cloud address. The developer needs to add EXPO_PUBLIC_SUPABASE_URL and
          EXPO_PUBLIC_SUPABASE_ANON_KEY to .env and build it again.
        </Text>
      </View>
    );
  }
  if (state.status === 'loading') {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }
  if (state.status === 'offline') {
    return (
      <View style={styles.center}>
        <Text variant="heading">Could not reach the cloud</Text>
        <Text tone="muted">{state.message}</Text>
        <Button label="Try again" onPress={retry} />
      </View>
    );
  }
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.background },
      }}
    />
  );
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    IBMPlexSans_400Regular,
    IBMPlexSans_500Medium,
    IBMPlexSans_600SemiBold,
  });
  // Without the font the app still works in the system font, so a font error does not block.
  if (!fontsLoaded && !fontError) return <View style={styles.center} />;
  return (
    <SafeAreaProvider>
      <StatusBar style="dark" />
      <AccountProvider>
        <LiveProvider>
          <Gate />
        </LiveProvider>
      </AccountProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  center: {
    flex: 1,
    justifyContent: 'center',
    padding: space.xl,
    gap: space.md,
    backgroundColor: colors.background,
  },
});
