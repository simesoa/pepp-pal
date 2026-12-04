import React, { useRef, useState } from 'react';
import { View, Pressable, ScrollView, Linking, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { onboardingKey } from '@/hooks/useOnboardingGate';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import { Button, Card, Icon, Text } from '@/components/ui';
import type { IconName } from '@/components/ui';
import { t } from '@/lib/i18n';
import type { TranslationKey } from '@/lib/i18n';

interface CardDef {
  id: string;
  icon: IconName;
  art: 'bg-butter' | 'bg-mint' | 'bg-pink' | 'bg-accent-soft';
  title: TranslationKey;
  body: TranslationKey;
  extra?: 'crisis';
}

// Copy mirrors docs/assets/landing-page-copy.md (anonymity, filter, reveal).
const CARDS: CardDef[] = [
  { id: 'anon', icon: 'user', art: 'bg-butter', title: 'onboarding.cards.anon.title', body: 'onboarding.cards.anon.body' },
  { id: 'filter', icon: 'shield', art: 'bg-mint', title: 'onboarding.cards.filter.title', body: 'onboarding.cards.filter.body' },
  { id: 'safety', icon: 'heart', art: 'bg-pink', title: 'onboarding.cards.safety.title', body: 'onboarding.cards.safety.body', extra: 'crisis' },
  { id: 'reveal', icon: 'sparkle', art: 'bg-accent-soft', title: 'onboarding.cards.reveal.title', body: 'onboarding.cards.reveal.body' },
];

export default function OnboardingScreen() {
  const router = useRouter();
  const { userId } = useAuth();
  const { replay } = useLocalSearchParams<{ replay?: string }>();
  const { width } = useWindowDimensions();
  const reduced = useReducedMotion();
  const scroller = useRef<React.ElementRef<typeof ScrollView>>(null);
  const [index, setIndex] = useState(0);
  const last = index === CARDS.length - 1;
  // Phone layout is the target: cap the pager width on wide web.
  const pageW = Math.min(width, 480);

  function onScrollEnd(e: NativeSyntheticEvent<NativeScrollEvent>) {
    setIndex(Math.round(e.nativeEvent.contentOffset.x / pageW));
  }

  function goTo(i: number) {
    scroller.current?.scrollTo({ x: i * pageW, animated: !reduced });
    setIndex(i);
  }

  async function finish() {
    if (replay !== '1') {
      if (userId) await AsyncStorage.setItem(onboardingKey(userId), '1').catch(() => {});
      // Fire-and-forget: if migration 012 is missing the local flag still holds.
      supabase.rpc('complete_onboarding', { p_completed: true }).then(() => {}, () => {});
    }
    if (replay === '1' && router.canGoBack()) router.back();
    else router.replace('/(app)/status');
  }

  return (
    <SafeAreaView className="flex-1 bg-bg">
      <View className="flex-1 w-full self-center" style={{ maxWidth: 480 }}>
        <View className="flex-row justify-end px-4 pt-2">
          <Pressable
            onPress={finish}
            accessibilityRole="button"
            accessibilityLabel={t('onboarding.skip')}
            accessibilityHint={t('onboarding.skipHint')}
            className="min-h-touch min-w-touch items-center justify-center px-3"
          >
            <Text variant="bodyBold" tone="secondary">{t('onboarding.skip')}</Text>
          </Pressable>
        </View>

        <ScrollView
          ref={scroller}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          onMomentumScrollEnd={onScrollEnd}
          className="flex-1"
          contentContainerStyle={{ alignItems: 'center' }}
        >
          {CARDS.map((c, i) => (
            <View
              key={c.id}
              style={{ width: pageW }}
              className="px-6 justify-center"
              // Only the visible page is reachable by screen readers; Next moves between pages.
              aria-hidden={i !== index}
              importantForAccessibility={i === index ? 'auto' : 'no-hide-descendants'}
            >
              <View className="items-center mb-6">
                <View className={`${c.art} border-[2.5px] border-line items-center justify-center`} style={{ width: 112, height: 112, borderTopLeftRadius: 64, borderTopRightRadius: 44, borderBottomRightRadius: 60, borderBottomLeftRadius: 48 }}>
                  <Icon name={c.icon} size={48} color={c.art === 'bg-accent-soft' ? 'text' : 'ink'} />
                </View>
              </View>
              <Text variant="display" className="text-center mb-3">{t(c.title)}</Text>
              <Text variant="body" tone="secondary" className="text-center">{t(c.body)}</Text>
              {c.extra === 'crisis' && (
                <View className="mt-6">
                  <Card variant="flat" tone="surface">
                    <View className="p-4 items-center">
                      <Pressable
                        onPress={() => Linking.openURL('tel:988')}
                        accessibilityRole="link"
                        accessibilityLabel={t('onboarding.cards.safety.call')}
                        accessibilityHint={t('onboarding.cards.safety.callHint')}
                        className="min-h-touch justify-center"
                      >
                        <Text variant="bodyBold" tone="accent" className="underline text-center">{t('onboarding.cards.safety.call')}</Text>
                      </Pressable>
                      <Text variant="footnote" tone="secondary" className="text-center mt-1">{t('onboarding.cards.safety.text')}</Text>
                    </View>
                  </Card>
                </View>
              )}
            </View>
          ))}
        </ScrollView>

        <View className="px-5 pb-6">
          <View
            className="flex-row justify-center items-center mb-5"
            accessible
            accessibilityRole="progressbar"
            accessibilityLabel={t('onboarding.progress', { current: index + 1, total: CARDS.length })}
            accessibilityValue={{ min: 1, max: CARDS.length, now: index + 1 }}
          >
            {CARDS.map((c, i) => (
              <View
                key={c.id}
                className={`h-3 rounded-full mx-1 border-2 border-line ${i === index ? 'w-8 bg-accent' : 'w-3 bg-surface'}`}
              />
            ))}
          </View>
          <Button
            label={last ? t('onboarding.letsGo') : t('onboarding.next')}
            size="lg"
            onPress={() => (last ? finish() : goTo(index + 1))}
          />
        </View>
      </View>
    </SafeAreaView>
  );
}
