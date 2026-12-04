import { Stack } from 'expo-router';
import { useTheme } from '@/lib/theme/ThemeContext';
import { useReducedMotion } from '@/hooks/useReducedMotion';

export default function AuthLayout() {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.bg },
        animation: reduced ? 'none' : 'slide_from_right',
      }}
    />
  );
}
