import React, { useEffect, useState } from 'react';
import { View, Linking } from 'react-native';
import { Screen, Text, Button, Card, Icon, Input, Banner } from '@/components/ui';
import { getMyAppeal, submitAppeal, MyAppeal } from '@/lib/trust';
import { track } from '@/lib/analytics';
import { SUPPORT_MAILTO } from '@/lib/config';
import { signOutWithCleanup } from '@/lib/notifications';
import { t } from '@/lib/i18n';

export default function BannedScreen() {
  const [appeal, setAppeal] = useState<MyAppeal | null>(null);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    track('banned_screen_viewed');
    getMyAppeal().then(setAppeal);
  }, []);

  async function sendAppeal() {
    setBusy(true);
    setError(null);
    const code = await submitAppeal(text.trim());
    setBusy(false);
    if (code === null) { setText(''); setAppeal(await getMyAppeal()); return; }
    setError(code === 'appeal_already_open' ? t('trust.appeal.already')
      : code === 'appeal_limit_reached' ? t('trust.appeal.limit') : t('trust.appeal.failed'));
  }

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

        <Card variant="flat" className="p-5 mt-6">
          <Text variant="title" className="mb-1">{t('trust.appeal.title')}</Text>
          {appeal ? (
            <View accessibilityLiveRegion="polite">
              <Text variant="body" className="mb-1">{t(`trust.appeal.${appeal.status}`)}</Text>
              {appeal.response ? <Text variant="footnote" tone="secondary">{t('trust.appeal.response', { text: appeal.response })}</Text> : null}
            </View>
          ) : null}
          {!appeal || appeal.status !== 'open' ? (
            <>
              <Text variant="footnote" tone="secondary" className="mb-3">{t('trust.appeal.body')}</Text>
              {error ? <View className="mb-3"><Banner tone="danger" message={error} /></View> : null}
              <Input
                label={t('trust.appeal.label')}
                placeholder={t('trust.appeal.placeholder')}
                value={text}
                onChangeText={setText}
                multiline
                numberOfLines={4}
                maxLength={1000}
                className="mb-3"
              />
              <Button label={t('trust.appeal.send')} variant="secondary" loading={busy} disabled={!text.trim()} onPress={sendAppeal} />
            </>
          ) : null}
        </Card>

        <Text variant="caption" tone="secondary" className="text-center mt-8 px-4">
          {t('banned.footer')}
        </Text>
      </View>
    </Screen>
  );
}
