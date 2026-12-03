import React, { useEffect, useState } from 'react';
import { Platform, Switch, Text, TouchableOpacity, View } from 'react-native';
import {
  getPushPrefs,
  isPushSupported,
  PushPrefs,
  requestAndRegister,
  savePushPrefs,
} from '@/lib/notifications';

const QUIET_START = 22;
const QUIET_END = 8;

function fmt(h: number) {
  const suffix = h >= 12 ? 'PM' : 'AM';
  return `${h % 12 === 0 ? 12 : h % 12} ${suffix}`;
}

/**
 * Notification toggle + quiet hours. Mount in Settings (native only; renders
 * nothing on web).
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
    <View className="bg-penn-card rounded-2xl p-4 mb-4">
      <View className="flex-row items-center justify-between">
        <View className="flex-1 pr-3">
          <Text className="text-penn-text text-base font-semibold">Notifications</Text>
          <Text className="text-penn-muted text-sm mt-1">
            Get a heads-up when your Penn Pal writes. Alerts never include message text.
          </Text>
        </View>
        <Switch value={prefs.enabled} onValueChange={onToggle} />
      </View>

      {prefs.enabled && (
        <View className="flex-row items-center justify-between mt-4">
          <View className="flex-1 pr-3">
            <Text className="text-penn-text text-sm">Quiet hours</Text>
            <Text className="text-penn-muted text-xs mt-1">
              {quietOn
                ? `No alerts ${fmt(prefs.quiet_start_hour!)} – ${fmt(prefs.quiet_end_hour!)}`
                : 'Off'}
            </Text>
          </View>
          <TouchableOpacity
            accessibilityRole="switch"
            onPress={() =>
              update({
                ...prefs,
                quiet_start_hour: quietOn ? null : QUIET_START,
                quiet_end_hour: quietOn ? null : QUIET_END,
              })
            }
          >
            <Text className="text-penn-accent text-sm font-semibold">{quietOn ? 'Turn off' : 'Turn on'}</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}
