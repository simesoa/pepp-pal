import React, { useRef, useState } from 'react';
import { View, Text, TouchableOpacity, SafeAreaView, ScrollView, Linking, useWindowDimensions } from 'react-native';
import type { NativeScrollEvent, NativeSyntheticEvent } from 'react-native';
import { useRouter, useLocalSearchParams } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { onboardingKey } from '@/hooks/useOnboardingGate';
import { track } from '@/lib/analytics';

interface Card {
  emoji: string;
  title: string;
  body: string;
  extra?: 'crisis';
}

// Copy mirrors docs/assets/landing-page-copy.md (anonymity, filter, reveal).
const CARDS: Card[] = [
  {
    emoji: '🎓',
    title: 'One anonymous classmate',
    body:
      "Penn Pal pairs you with one person from your graduating class. You won't know who they are. They won't know who you are. No names, no profiles, no feed — just one honest conversation that grows alongside you.",
  },
  {
    emoji: '🛡️',
    title: 'The identity filter',
    body:
      "To protect anonymity, Penn Pal automatically blocks messages that share phone numbers, emails, social handles, links, or names. If a message is blocked, just rephrase it. Penn Pal won't help either of you identify the other before the reveal.",
  },
  {
    emoji: '💜',
    title: 'Safety comes first',
    body:
      "You can report or block your Penn Pal at any time from the chat menu — you'll be rematched with someone new. If you're struggling, you're not alone.",
    extra: 'crisis',
  },
  {
    emoji: '🎉',
    title: 'The graduation reveal',
    body:
      "When you both graduate, you can choose to reveal yourselves — but only if you both want to. Until then, stay anonymous and say what you really think.",
  },
];

export default function OnboardingScreen() {
  const router = useRouter();
  const { userId } = useAuth();
  const { replay } = useLocalSearchParams<{ replay?: string }>();
  const { width } = useWindowDimensions();
  const scroller = useRef<ScrollView>(null);
  const [index, setIndex] = useState(0);
  const last = index === CARDS.length - 1;

  function onScrollEnd(e: NativeSyntheticEvent<NativeScrollEvent>) {
    setIndex(Math.round(e.nativeEvent.contentOffset.x / width));
  }

  function goTo(i: number) {
    scroller.current?.scrollTo({ x: i * width, animated: true });
    setIndex(i);
  }

  async function finish() {
    if (replay !== '1') {
      if (userId) await AsyncStorage.setItem(onboardingKey(userId), '1').catch(() => {});
      // Fire-and-forget: if migration 012 is missing the local flag still holds.
      supabase.rpc('complete_onboarding', { p_completed: true }).then(() => {}, () => {});
      track('onboarding_completed');
    }
    if (replay === '1' && router.canGoBack()) router.back();
    else router.replace('/(app)/status');
  }

  return (
    <SafeAreaView className="flex-1 bg-penn-bg">
      <View className="flex-row justify-end px-6 pt-4">
        <TouchableOpacity onPress={finish} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
          <Text className="text-penn-muted text-sm">Skip</Text>
        </TouchableOpacity>
      </View>

      <ScrollView
        ref={scroller}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={onScrollEnd}
        className="flex-1"
      >
        {CARDS.map((c) => (
          <View key={c.title} style={{ width }} className="px-8 justify-center">
            <View className="bg-penn-surface rounded-3xl px-6 py-8 border border-penn-border">
              <Text className="text-5xl text-center mb-4">{c.emoji}</Text>
              <Text className="text-penn-text text-2xl font-bold text-center mb-3">{c.title}</Text>
              <Text className="text-penn-muted text-[15px] leading-6 text-center">{c.body}</Text>
              {c.extra === 'crisis' && (
                <View className="mt-5 bg-penn-card rounded-2xl p-4 border border-penn-border">
                  <Text
                    className="text-penn-accent text-[15px] text-center"
                    onPress={() => Linking.openURL('tel:988')}
                  >
                    Call or text 988
                  </Text>
                  <Text className="text-penn-muted text-[13px] text-center mt-1">
                    or text HOME to 741741 (Crisis Text Line)
                  </Text>
                </View>
              )}
            </View>
          </View>
        ))}
      </ScrollView>

      <View className="px-6 pb-8">
        <View className="flex-row justify-center mb-5">
          {CARDS.map((c, i) => (
            <View
              key={c.title}
              className={`h-2 rounded-full mx-1 ${i === index ? 'w-6 bg-penn-accent' : 'w-2 bg-penn-border'}`}
            />
          ))}
        </View>
        <TouchableOpacity
          className="bg-penn-accent rounded-2xl py-4 items-center"
          onPress={() => (last ? finish() : goTo(index + 1))}
          activeOpacity={0.85}
        >
          <Text className="text-white text-base font-semibold">{last ? "Let's go" : 'Next'}</Text>
        </TouchableOpacity>
      </View>
    </SafeAreaView>
  );
}
