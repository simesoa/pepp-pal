/**
 * Blocking sheet shown when the Terms/Privacy version has been bumped (or the
 * user never accepted). Mounted in app/(app)/_layout.tsx. Fails open: if the
 * status can't be read (older database, offline) nothing is shown.
 */
import React, { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Banner, Button, Sheet, Text } from '@/components/ui';
import { useAuth } from '@/context/AuthContext';
import { acceptTerms, getTermsStatus, TermsStatus } from '@/lib/consent';
import { signOutWithCleanup } from '@/lib/notifications';
import { t } from '@/lib/i18n';

export function TermsAcceptance() {
  const { userId, isBanned } = useAuth();
  const router = useRouter();
  const [status, setStatus] = useState<TermsStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!userId || isBanned) return;
    let cancelled = false;
    getTermsStatus().then((s) => { if (!cancelled) setStatus(s); });
    return () => { cancelled = true; };
  }, [userId, isBanned]);

  async function accept() {
    if (!status) return;
    setBusy(true);
    setFailed(false);
    const ok = await acceptTerms(status.currentVersion);
    setBusy(false);
    if (ok) setStatus(null); else setFailed(true);
  }

  const link = (label: string, path: '/(app)/policy/terms' | '/(app)/policy/privacy') => (
    <Pressable
      onPress={() => router.push(path)}
      accessibilityRole="link"
      accessibilityLabel={label}
      className="min-h-touch justify-center"
    >
      <Text variant="footnote" tone="accent" className="underline">{label}</Text>
    </Pressable>
  );

  return (
    <Sheet visible={!!status?.needsAcceptance} onClose={() => {}} dismissable={false} title={t('trust.consent.title')} calm>
      <View accessibilityLiveRegion="polite">
        <Text variant="body" className="mb-3">{t('trust.consent.body')}</Text>
        {failed ? <View className="mb-3"><Banner tone="danger" message={t('trust.consent.failed')} /></View> : null}
      </View>
      <Button label={t('trust.consent.accept')} accessibilityHint={t('trust.consent.acceptHint')} onPress={accept} loading={busy} />
      <View className="mt-2">
        {link(t('trust.consent.terms'), '/(app)/policy/terms')}
        {link(t('trust.consent.privacy'), '/(app)/policy/privacy')}
        <Pressable
          onPress={() => signOutWithCleanup()}
          accessibilityRole="button"
          accessibilityLabel={t('trust.consent.signOut')}
          className="min-h-touch justify-center"
        >
          <Text variant="footnote" tone="secondary">{t('trust.consent.signOut')}</Text>
        </Pressable>
      </View>
    </Sheet>
  );
}
