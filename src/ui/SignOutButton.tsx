import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { Alert, Pressable, StyleSheet } from 'react-native';

import { useAccount } from '@/state/account';

import { colors, MIN_TOUCH } from './theme';

/** Asks first, because signing in again needs the email and password. */
export function SignOutButton() {
  const { signOut } = useAccount();
  const confirm = () =>
    Alert.alert('Sign out?', 'You will need your email and password to sign in again.', [
      { text: 'Stay signed in', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: () => void signOut() },
    ]);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="Sign out"
      onPress={confirm}
      style={({ pressed }) => [styles.button, pressed && { backgroundColor: colors.surfaceSunken }]}
    >
      <MaterialCommunityIcons name="logout" size={22} color={colors.textMuted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    width: MIN_TOUCH,
    height: MIN_TOUCH,
    borderRadius: MIN_TOUCH / 2,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
  },
});
