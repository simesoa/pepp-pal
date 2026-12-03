import React, { useEffect } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { useRevealStatus } from '@/hooks/useRevealStatus';
import { Button, Card, Icon, Text } from '@/components/ui';
import { t } from '@/lib/i18n';

interface RevealBannerProps {
  pairId: string;
  /** Reports whether the identity filter is relaxed for this pair. */
  onRelaxedChange?: (relaxed: boolean) => void;
}

/** Shown in chat once the graduation reveal is available for the pair. */
export function RevealBanner({ pairId, onRelaxedChange }: RevealBannerProps) {
  const router = useRouter();
  const { status } = useRevealStatus(pairId);
  const relaxed = status?.filter_relaxed ?? false;

  useEffect(() => {
    onRelaxedChange?.(relaxed);
  }, [relaxed, onRelaxedChange]);

  if (!status || !status.available) return null;
  if (status.revealed && status.confirmed) return null;

  let text = t('reveal.banner.open');
  let cta = t('reveal.banner.openCta');
  let tone: 'butter' | 'accentSoft' | 'mint' = 'butter';
  if (status.revealed) {
    text = t('reveal.banner.ready');
    cta = t('reveal.banner.readyCta');
    tone = 'mint';
  } else if (status.my_opted_in) {
    text = t('reveal.banner.waiting');
    cta = t('reveal.banner.waitingCta');
    tone = 'accentSoft';
  }

  const fg = tone === 'accentSoft' ? 'text-primary' : 'text-ink';
  return (
    <View className="mx-4 mt-3" accessibilityLiveRegion="polite">
      <Card tone={tone} variant="flat">
        <View className="p-3.5 flex-row items-center">
          <View className="mr-3"><Icon name="sparkle" size={22} color={tone === 'accentSoft' ? 'text' : 'ink'} /></View>
          <Text variant="footnote" tone="inherit" className={`flex-1 ${fg}`}>{text}</Text>
          <View className="ml-3">
            <Button
              label={cta}
              size="md"
              fullWidth={false}
              variant="primary"
              accessibilityHint={t('reveal.banner.ctaHint')}
              onPress={() => router.push({ pathname: '/(app)/reveal', params: { pairId } })}
            />
          </View>
        </View>
      </Card>
    </View>
  );
}
