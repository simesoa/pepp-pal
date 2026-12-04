import React, { useEffect, useState } from 'react';
import { Platform, View } from 'react-native';
import { Banner } from '@/components/ui/Banner';
import { t } from '@/lib/i18n';
import {
  detectPlatform, dismissInstallHint, isInstallHintDismissed, readEnv, shouldOfferInstall, InstallPlatform,
} from '@/lib/pwa';

interface InstallPromptEvent extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }>; }

/**
 * One-time "Add to Home Screen" hint for the mobile WEB build only (renders nothing on
 * native, on desktop, when already installed, or after dismissal). Android Chrome gets a real
 * install button via `beforeinstallprompt`; iOS Safari gets the Share -> Add to Home Screen steps
 * (iOS has no install API). Dismissal is remembered in localStorage.
 */
export function InstallHint() {
  const [visible, setVisible] = useState(false);
  const [platform, setPlatform] = useState<InstallPlatform>('other');
  const [promptEvent, setPromptEvent] = useState<InstallPromptEvent | null>(null);

  useEffect(() => {
    if (Platform.OS !== 'web') return;
    const env = readEnv();
    if (!shouldOfferInstall(env) || isInstallHintDismissed()) return;
    setPlatform(detectPlatform(env.userAgent ?? '', env.maxTouchPoints ?? 0));
    setVisible(true);
    const onPrompt = (e: Event) => { e.preventDefault(); setPromptEvent(e as InstallPromptEvent); };
    const onInstalled = () => { dismissInstallHint(); setVisible(false); };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  if (!visible) return null;

  const close = () => { dismissInstallHint(); setVisible(false); };
  const install = async () => {
    if (!promptEvent) return;
    try { await promptEvent.prompt(); await promptEvent.userChoice; } finally { close(); }
  };

  return (
    <View className="px-4 pt-3" testID="install-hint">
      <Banner
        tone="info"
        title={t('pwa.installHint.title')}
        message={platform === 'ios' ? t('pwa.installHint.ios') : t('pwa.installHint.android')}
        actionLabel={promptEvent ? t('pwa.installHint.install') : undefined}
        onAction={promptEvent ? install : undefined}
        onDismiss={close}
      />
    </View>
  );
}
