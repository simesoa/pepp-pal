import React, { useState } from 'react';
import { Linking, Platform, View } from 'react-native';
import { Sheet, Text, Card, Button, Banner } from '@/components/ui';
import { useRouter } from 'expo-router';
import { RESOURCES_HANDOFF_PARAM, RESOURCES_ROUTE } from '@/lib/resources';
import { t } from '@/lib/i18n';

interface SafetyModalProps {
  visible: boolean;
  onClose: () => void;
}

// iOS separates the sms body with '&', Android/others with '?'.
const SMS_URL = `sms:741741${Platform.OS === 'ios' ? '&' : '?'}body=HOME`;

/** Calm crisis-resource sheet: flat cards, no alarm colours, tappable actions. */
export function SafetyModal({ visible, onClose }: SafetyModalProps) {
  const router = useRouter();
  const [openFailed, setOpenFailed] = useState(false);

  function open(url: string) {
    setOpenFailed(false);
    Linking.openURL(url).catch(() => setOpenFailed(true));
  }

  function close() {
    setOpenFailed(false);
    onClose();
  }

  return (
    <Sheet visible={visible} onClose={close} title={t('safety.support.title')} testID="safety-modal">
      <Text variant="body" tone="secondary" className="mb-5">
        {t('safety.support.intro')}
      </Text>

      {openFailed ? (
        <View className="mb-4">
          <Banner tone="info" message={t('safety.support.openError')} />
        </View>
      ) : null}

      <Card variant="flat" tone="mint" className="p-4 mb-4">
        <Text variant="overline" tone="inherit" className="text-ink mb-1">{t('safety.support.lifelineOverline')}</Text>
        <Text variant="bodyBold" tone="inherit" className="text-ink mb-1">{t('safety.support.lifelineTitle')}</Text>
        <Text variant="footnote" tone="inherit" className="text-ink font-body mb-4">{t('safety.support.lifelineBody')}</Text>
        <Button
          label={t('safety.support.call')}
          leftIcon="phone"
          onPress={() => open('tel:988')}
          accessibilityHint={t('safety.support.callHint')}
        />
      </Card>

      <Card variant="flat" tone="butter" className="p-4 mb-5">
        <Text variant="overline" tone="inherit" className="text-ink mb-1">{t('safety.support.textlineOverline')}</Text>
        <Text variant="bodyBold" tone="inherit" className="text-ink mb-1">{t('safety.support.textlineTitle')}</Text>
        <Text variant="footnote" tone="inherit" className="text-ink font-body mb-4">{t('safety.support.textlineBody')}</Text>
        <Button
          label={t('safety.support.text')}
          variant="secondary"
          leftIcon="chat"
          onPress={() => open(SMS_URL)}
          accessibilityHint={t('safety.support.textHint')}
        />
      </Card>

      <View className="mb-3">
        <Button
          label={t('resources.menu.title')}
          variant="secondary"
          leftIcon="heart"
          onPress={() => {
            close();
            router.push({ pathname: RESOURCES_ROUTE, params: { [RESOURCES_HANDOFF_PARAM]: '1' } });
          }}
          accessibilityHint={t('resources.menu.subtitle')}
        />
      </View>

      <Button label={t('common.close')} variant="ghost" onPress={close} />
    </Sheet>
  );
}
