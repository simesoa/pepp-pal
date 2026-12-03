import '../global.css';
import { useEffect } from 'react';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import AppErrorBoundary from '@/components/AppErrorBoundary';
import { initMonitoring, setMonitoringUser } from '@/lib/monitoring';

initMonitoring();

SplashScreen.preventAutoHideAsync();

function RootNavigator() {
  const { session, isLoading, isBanned } = useAuth();
  const monitoredUserId = session?.user?.id;
  useEffect(() => { setMonitoringUser(monitoredUserId); }, [monitoredUserId]);
  const segments = useSegments();
  const router = useRouter();

  useEffect(() => {
    if (isLoading) return;

    SplashScreen.hideAsync();

    const inAuthGroup  = segments[0] === '(auth)';
    const inBanned     = segments[0] === '(app)' && segments[1] === 'banned';
    const inAdmin      = segments[0] === '(admin)';
    const inPublic     = segments[0] === '(public)';
    // Password-recovery screen manages its own session handling
    const inReset      = segments[0] === 'auth' && segments[1] === 'reset-password';
    if (inReset) {
      SplashScreen.hideAsync();
      return;
    }

    if (!session && !inAuthGroup && !inPublic) {
      router.replace('/(auth)/welcome');
      return;
    }

    if (session) {
      // Banned users are locked to the banned screen
      if (isBanned && !inBanned && !inPublic) {
        router.replace('/(app)/banned');
        return;
      }

      // Non-banned users should not sit on the banned screen
      if (!isBanned && inBanned) {
        router.replace('/(app)/status');
        return;
      }

      // Push logged-in users out of the auth group
      if (inAuthGroup) {
        router.replace('/(app)/status');
      }
    }
  }, [session, isLoading, isBanned, segments, router]);

  return (
    <>
      <StatusBar style="light" />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(auth)" />
        <Stack.Screen name="(app)" />
        <Stack.Screen name="(admin)" />
        <Stack.Screen name="(public)" />
        <Stack.Screen name="auth/reset-password" />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  return (
    <AppErrorBoundary>
      <AuthProvider>
        <RootNavigator />
      </AuthProvider>
    </AppErrorBoundary>
  );
}
