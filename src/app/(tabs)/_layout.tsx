import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { Redirect } from 'expo-router';
import { Tabs } from 'expo-router/tabs';
import { Alert, Pressable, StyleSheet } from 'react-native';

import { useAccount } from '@/state/account';
import type { IconName } from '@/ui/Button';
import { colors, fonts, MIN_TOUCH, space } from '@/ui/theme';

function tabIcon(name: IconName) {
  return function TabIcon({ focused, size }: { focused: boolean; size: number }) {
    return <MaterialCommunityIcons name={name} color={focused ? colors.accent : colors.textMuted} size={size} />;
  };
}

function SignOutButton() {
  const { signOut } = useAccount();
  const confirm = () =>
    Alert.alert('Sign out?', 'You will need your email and password to sign in again.', [
      { text: 'Stay signed in', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => void signOut() },
    ]);
  return (
    <Pressable accessibilityRole="button" accessibilityLabel="Sign out" onPress={confirm} style={styles.iconButton}>
      <MaterialCommunityIcons name="logout" size={22} color={colors.textMuted} />
    </Pressable>
  );
}

export default function TabsLayout() {
  const { state } = useAccount();
  if (state.status !== 'signed-in') return <Redirect href="/sign-in" />;
  return (
    <Tabs
      screenOptions={{
        headerStyle: { backgroundColor: colors.surface },
        headerShadowVisible: false,
        headerTitleStyle: { fontFamily: fonts.semibold, fontSize: 20, color: colors.text },
        headerTitleAlign: 'left',
        headerRight: () => <SignOutButton />,
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarLabelStyle: { fontFamily: fonts.medium, fontSize: 13 },
        tabBarStyle: { backgroundColor: colors.surface, borderTopColor: colors.border },
        sceneStyle: { backgroundColor: colors.background },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Home', headerTitle: 'Laundry Monitor', tabBarIcon: tabIcon('view-dashboard-outline') }} />
      <Tabs.Screen name="unpaid" options={{ title: 'Unpaid', tabBarIcon: tabIcon('account-cash-outline') }} />
      <Tabs.Screen name="machines" options={{ title: 'Machines', tabBarIcon: tabIcon('washing-machine') }} />
      <Tabs.Screen name="report" options={{ title: 'Daily report', tabBarIcon: tabIcon('file-chart-outline') }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  iconButton: {
    minWidth: MIN_TOUCH,
    minHeight: MIN_TOUCH,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: space.sm,
  },
});
