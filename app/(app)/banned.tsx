import React, { useEffect } from 'react';
import { View, Linking } from 'react-native';
import { Screen, Text, Button, Card, Icon } from '@/components/ui';
import { track } from '@/lib/analytics';
import { SUPPORT_MAILTO } from '@/lib/config';
import { signOutWithCleanup } from '@/lib/notifications';
import { t } from '@/lib/i18n';

export default function BannedScreen() {
  useEffect(() => {
    track('banned_screen_viewed');
  }, []);

  async function handleSignOut() {
    await signOutWithCleanup();
  }

  // Calm mode (safety surface): flat card, no bouncy motion.
  return (
    <Screen scroll>
      <View className="flex-1 justify-center pt-16">
        <Card variant="flat" className="p-6 items-center">
          <View className="w-16 h-16 rounded-full bg-danger-soft border-[2.5px] border-line items-center justify-center mb-5">
            <Icon name="shield" size={28} color="ink" />
          </View>
          <Text variant="display" className="text-center mb-3">{t('banned.title')}</Text>
          <Text variant="body" tone="secondary" className="text-center">{t('banned.body')}</Text>
        </Card>

        <View className="mt-6" style={{ gap: 12 }}>
          <Button
            label={t('banned.contact')}
            accessibilityHint={t('banned.contactHint')}
            leftIcon="chat"
            onPress={() =>
              Linking.openURL(`${SUPPORT_MAILTO}?subject=${t('banned.mailSubject')}`)
            }
          />
          <Button label={t('banned.signOut')} variant="secondary" leftIcon="logout" onPress={handleSignOut} />
        </View>

        <Text variant="caption" tone="secondary" className="text-center mt-8 px-4">
          {t('banned.footer')}
        </Text>
      </View>
    </Screen>
  );
}
