import '../global.css';
import { useEffect } from 'react';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { ThemeProvider, useTheme } from '@/lib/theme/ThemeContext';
import { ToastProvider } from '@/components/ui/Toast';
import { ConfirmProvider } from '@/components/ui/ConfirmSheet';
import { useFontsReady } from '@/lib/fonts';
import { isUiGalleryEnabled } from '@/lib/devFlags';
import AppErrorBoundary from '@/components/AppErrorBoundary';
import { useAuthLinkListener } from '@/lib/useAuthLinkListener';
import { initMonitoring, setMonitoringUser } from '@/lib/monitoring';

initMonitoring();

SplashScreen.preventAutoHideAsync();

function RootNavigator() {
  const { session, isLoading, isBanned } = useAuth();
  const monitoredUserId = session?.user?.id;
  useEffect(() => { setMonitoringUser(monitoredUserId); }, [monitoredUserId]);
  const segments: string[] = useSegments();
  const router = useRouter();
  const fontsReady = useFontsReady();
  const { isDark } = useTheme();
  useAuthLinkListener();

  // Hide the splash once auth is resolved AND fonts are loaded/failed/timed out.
  useEffect(() => {
    if (!isLoading && fontsReady) SplashScreen.hideAsync();
  }, [isLoading, fontsReady]);

  useEffect(() => {
    if (isLoading) return;

    const inAuthGroup  = segments[0] === '(auth)';
    const inBanned     = segments[0] === '(app)' && segments[1] === 'banned';
    const inAdmin      = segments[0] === '(admin)';
    const inPublic     = segments[0] === '(public)';
    // Password-recovery screen manages its own session handling
    const inReset      = segments[0] === 'auth' && segments[1] === 'reset-password';
    // Dev-only UI gallery (guarded by its own layout in production).
    const inDev        = segments[0] === '(dev)' && isUiGalleryEnabled();
    // Email-confirmation landing screen resolves its own session (native: deep-link exchange)
    const inCallback   = segments[0] === 'auth' && segments[1] === 'callback';
    if (inReset || inCallback || inDev) {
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
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <Stack screenOptions={{ headerShown: false }}>
        <Stack.Screen name="(auth)" />
        <Stack.Screen name="(app)" />
        <Stack.Screen name="(admin)" />
        <Stack.Screen name="(public)" />
        <Stack.Screen name="auth/callback" />
        <Stack.Screen name="auth/reset-password" />
        <Stack.Screen name="(dev)" />
      </Stack>
    </>
  );
}

export default function RootLayout() {
  return (
    <AppErrorBoundary>
      <ThemeProvider>
        <ToastProvider>
          <ConfirmProvider>
            <AuthProvider>
              <RootNavigator />
            </AuthProvider>
          </ConfirmProvider>
        </ToastProvider>
      </ThemeProvider>
    </AppErrorBoundary>
  );
}
