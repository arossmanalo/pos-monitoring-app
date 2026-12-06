import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { Redirect } from 'expo-router';
import { Tabs } from 'expo-router/tabs';

import { useAccount } from '@/state/account';
import type { IconName } from '@/ui/Button';
import { colors, fonts } from '@/ui/theme';

function tabIcon(name: IconName) {
  return function TabIcon({ focused, size }: { focused: boolean; size: number }) {
    return <MaterialCommunityIcons name={name} color={focused ? colors.accent : colors.textMuted} size={size} />;
  };
}

export default function TabsLayout() {
  const { state } = useAccount();
  if (state.status !== 'signed-in') return <Redirect href="/sign-in" />;
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.textMuted,
        tabBarLabelStyle: { fontFamily: fonts.medium, fontSize: 12, lineHeight: 16 },
        tabBarStyle: { backgroundColor: colors.surface, borderTopWidth: 0, elevation: 0 },
        sceneStyle: { backgroundColor: colors.background },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Home', tabBarIcon: tabIcon('view-dashboard-outline') }} />
      <Tabs.Screen name="unpaid" options={{ title: 'Unpaid', tabBarIcon: tabIcon('wallet-outline') }} />
      <Tabs.Screen name="machines" options={{ title: 'Machines', tabBarIcon: tabIcon('washing-machine') }} />
      <Tabs.Screen name="report" options={{ title: 'Report', tabBarIcon: tabIcon('chart-box-outline') }} />
    </Tabs>
  );
}
