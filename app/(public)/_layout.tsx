import { Stack } from 'expo-router';

/**
 * Public, unauthenticated pages (store-required policy / support / deletion
 * URLs). Served at /privacy, /terms, /guidelines, /support, /delete-account.
 * Requires the auth-guard exemption described in docs/release-checklist.md
 * ("Public pages") in app/_layout.tsx.
 */
export default function PublicLayout() {
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: '#0e0e12' },
      }}
    />
  );
}
