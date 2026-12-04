import { Stack } from 'expo-router';
import { useTheme } from '@/lib/theme/ThemeContext';
import { useNotifications } from '@/hooks/useNotifications';
import { useOnboardingGate } from '@/hooks/useOnboardingGate';
import { WarningNotice } from '@/components/WarningNotice';
import { TermsAcceptance } from '@/components/TermsAcceptance';
import { InstallHint } from '@/components/InstallHint';

export default function AppLayout() {
  const { colors } = useTheme();
  useNotifications();
  useOnboardingGate(); // first-run redirect to /onboarding (see docs/SENDOFF.md)
  return (
    <>
    <WarningNotice />
    <TermsAcceptance />
    <InstallHint />
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.bg },
        animation: 'fade',
      }}
    >
      <Stack.Screen name="status" />
      <Stack.Screen name="waiting" />
      <Stack.Screen name="chat" />
      <Stack.Screen name="settings" options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="onboarding" options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="banned" />
      <Stack.Screen name="checkin" options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="research-consent" options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="policy/privacy" options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="policy/terms" options={{ animation: 'slide_from_right' }} />
      <Stack.Screen name="policy/guidelines" options={{ animation: 'slide_from_right' }} />
    </Stack>
    </>
  );
}
