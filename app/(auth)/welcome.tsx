import React, { useEffect, useRef } from 'react';
import { Animated, Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Button, Card, Icon, PairMark, Screen, Text } from '@/components/ui';
import type { IconName } from '@/components/ui';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import { t } from '@/lib/i18n';

const PROPS: { icon: IconName; tone: 'butter' | 'mint' | 'pink'; key: 'prop1' | 'prop2' | 'prop3' }[] = [
  { icon: 'lock', tone: 'butter', key: 'prop1' },
  { icon: 'heart', tone: 'mint', key: 'prop2' },
  { icon: 'chat', tone: 'pink', key: 'prop3' },
];

const POLICY_LINKS = [
  { key: 'privacy', route: '/(app)/policy/privacy' },
  { key: 'terms', route: '/(app)/policy/terms' },
  { key: 'guidelines', route: '/(app)/policy/guidelines' },
] as const;

export default function WelcomeScreen() {
  const router = useRouter();
  const reduced = useReducedMotion();
  const fadeAnim = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  const slideAnim = useRef(new Animated.Value(reduced ? 0 : 24)).current;

  useEffect(() => {
    if (reduced) {
      fadeAnim.setValue(1);
      slideAnim.setValue(0);
      return;
    }
    Animated.parallel([
      Animated.timing(fadeAnim, { toValue: 1, duration: 600, delay: 100, useNativeDriver: true }),
      Animated.timing(slideAnim, { toValue: 0, duration: 600, delay: 100, useNativeDriver: true }),
    ]).start();
  }, [fadeAnim, slideAnim, reduced]);

  return (
    <Screen scroll>
      <Animated.View style={{ opacity: fadeAnim, transform: [{ translateY: slideAnim }] }}>
        <View className="pt-10 pb-6">
          <View className="mb-6" accessible accessibilityRole="image" accessibilityLabel={t('auth.welcome.pairA11y')}>
            <PairMark seed="penn-pal-welcome" size={96} />
          </View>
          <Text variant="hero" className="mb-3">{t('auth.welcome.title')}</Text>
          <View accessible accessibilityLabel={t('auth.welcome.tagline')}>
            <Text variant="bodyBold" tone="secondary" importantForAccessibility="no">{t('auth.welcome.taglineA')}</Text>
            <Text variant="bodyBold" tone="secondary" importantForAccessibility="no">{t('auth.welcome.taglineB')}</Text>
            <Text variant="bodyBold" tone="accent" importantForAccessibility="no">{t('auth.welcome.taglineC')}</Text>
          </View>
        </View>

        <View className="gap-y-3 mb-8">
          {PROPS.map(({ icon, tone, key }) => (
            <Card key={key} tone={tone}>
              <View className="flex-row items-center p-4" accessible accessibilityLabel={t(`auth.welcome.${key}`)}>
                <View className="mr-3"><Icon name={icon} size={24} color="ink" /></View>
                <Text variant="footnote" tone="inherit" className="text-ink flex-1" importantForAccessibility="no">
                  {t(`auth.welcome.${key}`)}
                </Text>
              </View>
            </Card>
          ))}
        </View>

        <View className="gap-y-3">
          <Button size="lg" label={t('auth.welcome.getStarted')} onPress={() => router.push('/(auth)/signup')} />
          <Button size="lg" variant="secondary" label={t('auth.welcome.signIn')} onPress={() => router.push('/(auth)/login')} />
        </View>

        <View className="flex-row justify-center flex-wrap gap-x-2 pt-4">
          {POLICY_LINKS.map(({ key, route }) => (
            <Pressable
              key={key}
              accessibilityRole="link"
              accessibilityLabel={t(`auth.welcome.${key}`)}
              onPress={() => router.push(route as Parameters<typeof router.push>[0])}
              className="min-h-touch min-w-touch items-center justify-center px-2"
            >
              <Text variant="caption" tone="secondary" className="underline">{t(`auth.welcome.${key}`)}</Text>
            </Pressable>
          ))}
        </View>
      </Animated.View>
    </Screen>
  );
}
