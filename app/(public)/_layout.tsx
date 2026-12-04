import { Stack } from 'expo-router';
import { useTheme } from '@/lib/theme/ThemeContext';

/**
 * Public, unauthenticated pages (store-required policy / support / deletion
 * URLs). Served at /privacy, /terms, /guidelines, /support, /delete-account.
 * Requires the auth-guard exemption described in docs/release-checklist.md
 * ("Public pages") in app/_layout.tsx.
 */
export default function PublicLayout() {
  const { colors } = useTheme();
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.bg },
      }}
    />
  );
}
