import { useEffect } from 'react';
import { Stack, useRouter } from 'expo-router';
import { useAuth } from '@/context/AuthContext';
import { View, ActivityIndicator } from 'react-native';
import { useTheme } from '@/lib/theme/ThemeContext';
import { t } from '@/lib/i18n';

export default function AdminLayout() {
  const { isAdmin, isLoading, session } = useAuth();
  const router = useRouter();
  const { colors } = useTheme();

  useEffect(() => {
    if (isLoading) return;
    if (!session || !isAdmin) {
      // Silently redirect non-admins; no error message that leaks admin route existence
      router.replace('/(app)/status');
    }
  }, [isAdmin, isLoading, session, router]);

  if (isLoading || !isAdmin) {
    return (
      <View
        accessibilityRole="progressbar"
        accessibilityLabel={t('admin.common.loading')}
        style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' }}
      >
        <ActivityIndicator color={colors.accent} />
      </View>
    );
  }

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: colors.bg },
        animation: 'slide_from_right',
      }}
    />
  );
}
