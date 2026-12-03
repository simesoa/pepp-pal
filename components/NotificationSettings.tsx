import React, { useEffect, useState } from 'react';
import { View } from 'react-native';
import { Card, ListRow, Text } from '@/components/ui';
import {
  getPushPrefs,
  isPushSupported,
  PushPrefs,
  requestAndRegister,
  savePushPrefs,
} from '@/lib/notifications';
import { t } from '@/lib/i18n';

const QUIET_START = 22;
const QUIET_END = 8;

function fmt(h: number) {
  const suffix = h >= 12 ? t('settings.notifications.pm') : t('settings.notifications.am');
  return `${h % 12 === 0 ? 12 : h % 12} ${suffix}`;
}

/**
 * Notification toggle + quiet hours, rendered as ListRows so it sits inside a
 * settings group Card. Native only; renders nothing on web.
 */
export default function NotificationSettings() {
  const [prefs, setPrefs] = useState<PushPrefs | null>(null);

  useEffect(() => {
    if (!isPushSupported) return;
    getPushPrefs().then(setPrefs);
  }, []);

  if (!isPushSupported || !prefs) return null;

  const quietOn = prefs.quiet_start_hour !== null && prefs.quiet_end_hour !== null;

  async function update(next: PushPrefs) {
    const prev = prefs;
    setPrefs(next);
    if (!(await savePushPrefs(next))) setPrefs(prev);
  }

  async function onToggle(enabled: boolean) {
    if (enabled) await requestAndRegister();
    await update({ ...prefs!, enabled });
  }

  return (
    <View className="mb-5">
      <Text variant="overline" tone="secondary" className="mb-2 ml-2">{t('settings.sections.notifications')}</Text>
      <Card>
      <ListRow
        last={!prefs.enabled}
        icon="bell"
        tile="butter"
        title={t('settings.notifications.title')}
        subtitle={t('settings.notifications.sub')}
        switchValue={prefs.enabled}
        onSwitchChange={onToggle}
      />
      {prefs.enabled && (
        <ListRow
          last
          icon="moon"
          tile="accentSoft"
          title={t('settings.notifications.quiet')}
          subtitle={
            quietOn
              ? t('settings.notifications.quietOn', { start: fmt(prefs.quiet_start_hour!), end: fmt(prefs.quiet_end_hour!) })
              : t('settings.notifications.quietOff')
          }
          switchValue={quietOn}
          onSwitchChange={(on) =>
            update({
              ...prefs,
              quiet_start_hour: on ? QUIET_START : null,
              quiet_end_hour: on ? QUIET_END : null,
            })
          }
        />
      )}
      </Card>
    </View>
  );
}
