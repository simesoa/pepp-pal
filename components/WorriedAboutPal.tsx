import React, { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { Banner, Button, Chip, Text } from '@/components/ui';
import { CARE_CONCERNS, RESOURCES_ROUTE, type CareConcern } from '@/lib/resources';
import { t } from '@/lib/i18n';

const TIP_KEYS = ['resources.worried.tips.listen', 'resources.worried.tips.noFix', 'resources.worried.tips.ask', 'resources.worried.tips.encourage'] as const;

/**
 * "I'm worried about my Pal": tips + resources + a private note to Penn Pal's team.
 * The partner is never told. Content only; the caller supplies the Sheet.
 */
export function WorriedAboutPal({ pairId, onBack, onClose }: { pairId: string; onBack: () => void; onClose: () => void }) {
  const router = useRouter();
  const [concern, setConcern] = useState<CareConcern | null>(null);
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit() {
    if (!concern) return;
    setError(null);
    setBusy(true);
    const { error: rpcError } = await supabase.rpc('submit_care_alert', { p_pair_id: pairId, p_concern: concern });
    setBusy(false);
    if (rpcError) {
      setError(rpcError.message?.startsWith('rate_limited') ? t('resources.worried.rateLimited') : t('resources.worried.error'));
      return;
    }
    setSent(true);
  }

  function openResources() {
    onClose();
    router.push(RESOURCES_ROUTE);
  }

  return (
    <View testID="worried-about-pal">
      <Text variant="body" tone="secondary" className="mb-4">{t('resources.worried.intro')}</Text>

      <Text variant="overline" tone="secondary" className="mb-2" accessibilityRole="header">{t('resources.worried.tipsTitle')}</Text>
      <View className="mb-4" style={{ gap: 8 }}>
        {TIP_KEYS.map((k) => (
          <View key={k} className="flex-row">
            <Text variant="body" className="mr-2">•</Text>
            <Text variant="body" className="flex-1">{t(k)}</Text>
          </View>
        ))}
      </View>
      <Text variant="footnote" tone="secondary" className="mb-5">{t('resources.worried.emergency')}</Text>

      {sent ? (
        <View className="mb-4"><Banner tone="success" title={t('resources.worried.sentTitle')} message={t('resources.worried.sentBody')} /></View>
      ) : (
        <>
          <Text variant="overline" tone="secondary" className="mb-2" accessibilityRole="header">{t('resources.worried.concernTitle')}</Text>
          <View accessibilityRole="radiogroup" accessibilityLabel={t('resources.worried.concernTitle')} className="flex-row flex-wrap mb-2" style={{ gap: 8 }}>
            {CARE_CONCERNS.map((c) => (
              <Chip key={c} label={t(`resources.worried.concern.${c}`)} selected={concern === c} onPress={() => setConcern(c)} />
            ))}
          </View>
          <Text variant="caption" tone="secondary" className="mb-4">{t('resources.worried.privacy')}</Text>
          {error ? <View className="mb-4"><Banner tone="danger" message={error} /></View> : null}
          <Button label={t('resources.worried.submit')} onPress={submit} disabled={!concern} loading={busy} />
        </>
      )}

      <View style={{ gap: 10, marginTop: 10 }}>
        <Button label={t('resources.worried.seeResources')} variant="secondary" leftIcon="heart" onPress={openResources} />
        <Button label={t('common.back')} variant="ghost" onPress={onBack} disabled={busy} />
      </View>
    </View>
  );
}
