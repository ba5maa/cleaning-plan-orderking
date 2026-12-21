import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { ActivityIndicator, View } from 'react-native';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { NotificationsBridge } from '../src/features/notifications';
import { AuthProvider, useAuth } from '../src/lib/auth';
import { SyncProvider } from '../src/lib/sync';
import { DoneAccessory } from '../src/ui';
import { ThemeProvider, useTheme } from '../src/ui/theme';

const queryClient = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 20_000, refetchOnReconnect: true } },
});

function RootNav() {
  const { status } = useAuth();
  const { colors, scheme } = useTheme();
  const header = {
    headerShown: true,
    headerStyle: { backgroundColor: colors.surface },
    headerTintColor: colors.brand,
    headerTitleStyle: { color: colors.ink, fontWeight: '700' as const },
    headerShadowVisible: false,
    headerBackButtonDisplayMode: 'minimal' as const,
    contentStyle: { backgroundColor: colors.bg },
  };
  if (status === 'loading') {
    return <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}><ActivityIndicator color={colors.brand} size="large" /></View>;
  }
  return (
    <>
      <StatusBar style={scheme === 'dark' ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }}>
        <Stack.Protected guard={status === 'anon'}>
          <Stack.Screen name="(auth)" />
        </Stack.Protected>
        <Stack.Protected guard={status === 'authed'}>
          <Stack.Screen name="(tabs)" />
          <Stack.Screen name="scan-details" options={{ ...header, title: 'Confirm cleaning', presentation: 'modal', gestureEnabled: false, headerBackVisible: false }} />
          <Stack.Screen name="scan-result" options={{ gestureEnabled: false }} />
          <Stack.Screen name="room/[roomId]" options={{ ...header, title: 'Room' }} />
          <Stack.Screen name="scan/[id]" options={{ ...header, title: 'Cleaning' }} />
          <Stack.Screen name="queue/[id]" options={{ ...header, title: 'Sync item' }} />
          <Stack.Screen name="sync" options={{ ...header, title: 'Sync details' }} />
          <Stack.Screen name="change-password" options={{ ...header, title: 'Change password', presentation: 'modal' }} />
          <Stack.Screen name="edit-name" options={{ ...header, title: 'Your name', presentation: 'modal' }} />
          <Stack.Screen name="appearance" options={{ ...header, title: 'Appearance' }} />
          <Stack.Screen name="notifications" options={{ ...header, title: 'Notifications' }} />
        </Stack.Protected>
      </Stack>
    </>
  );
}

export default function Root() {
  return (
    <SafeAreaProvider>
      <KeyboardProvider>
        <ThemeProvider>
          <QueryClientProvider client={queryClient}>
            <AuthProvider>
              <SyncProvider>
                <NotificationsBridge />
                <RootNav />
                <DoneAccessory />
              </SyncProvider>
            </AuthProvider>
          </QueryClientProvider>
        </ThemeProvider>
      </KeyboardProvider>
    </SafeAreaProvider>
  );
}
