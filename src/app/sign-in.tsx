import { Redirect } from 'expo-router';
import { useState } from 'react';
import { KeyboardAvoidingView, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { useAccount } from '@/state/account';
import { Button } from '@/ui/Button';
import { Notice } from '@/ui/layout';
import { Text } from '@/ui/Text';
import { TextField } from '@/ui/TextField';
import { colors, space } from '@/ui/theme';

export default function SignIn() {
  const { state, signIn } = useAccount();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (state.status === 'signed-in') return <Redirect href="/" />;
  const notice = state.status === 'signed-out' ? state.notice : null;

  const submit = () => {
    if (busy) return;
    if (email.trim() === '' || password === '') {
      setError('Enter the email and password of your cloud account.');
      return;
    }
    setBusy(true);
    setError(null);
    signIn(email, password).catch((failure: unknown) => {
      setError(failure instanceof Error ? failure.message : 'Signing in failed. Try again.');
      setBusy(false);
    });
  };

  return (
    <SafeAreaView style={styles.safe}>
      <KeyboardAvoidingView style={styles.flex} behavior="height">
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.form}>
            <View style={styles.heading}>
              <Text variant="title">Laundry shop monitor</Text>
              <Text tone="muted">Sales, unpaid orders and the machine log from the counter tablet. View only.</Text>
            </View>
            {notice !== null && error === null && <Notice tone="warning">{notice}</Notice>}
            {error !== null && <Notice tone="danger">{error}</Notice>}
            <TextField
              label="Email"
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              autoCapitalize="none"
              returnKeyType="next"
            />
            <TextField
              label="Password"
              value={password}
              onChangeText={setPassword}
              secureTextEntry
              autoCapitalize="none"
              returnKeyType="done"
              onSubmitEditing={submit}
            />
            <Button label="Sign in" onPress={submit} busy={busy} block />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.background },
  flex: { flex: 1 },
  content: { flexGrow: 1, justifyContent: 'center', padding: space.xl },
  form: { width: '100%', maxWidth: 440, alignSelf: 'center', gap: space.lg },
  heading: { gap: space.xs, marginBottom: space.sm },
});
