import React, { useEffect, useRef } from 'react';
import { View, Pressable, ScrollView, Animated } from 'react-native';
import { pickPrompts, StarterPrompt } from '@/lib/starterPrompts';
import { EmptyState, PairMark, Text } from '@/components/ui';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import { t } from '@/lib/i18n';

interface StarterPromptsProps {
  /** Stable seed so prompts don't reshuffle (use pairId or userId) */
  seed: string;
  /** Called when the user taps a prompt – passes the prompt text */
  onSelect: (text: string) => void;
  /** If true, renders a compact inline "nudge" variant instead of the full card */
  nudge?: boolean;
}

function PromptChip({ p, onSelect, wide }: { p: StarterPrompt; onSelect: (t: string) => void; wide?: boolean }) {
  return (
    <Pressable
      onPress={() => onSelect(p.text)}
      accessibilityRole="button"
      accessibilityLabel={t('chat.starter.useA11y', { text: p.text })}
      accessibilityHint={t('chat.starter.useHint')}
      className={`bg-surface border-2 border-line rounded-2xl px-4 py-3 min-h-touch justify-center active:bg-surface-2 ${wide ? '' : 'max-w-[240px]'}`}
    >
      <Text variant="footnote" className={wide ? 'text-center' : ''}>{p.text}</Text>
    </Pressable>
  );
}

export function StarterPrompts({ seed, onSelect, nudge = false }: StarterPromptsProps) {
  const reduced = useReducedMotion();
  const fadeAnim = useRef(new Animated.Value(reduced ? 1 : 0)).current;

  useEffect(() => {
    if (reduced) {
      fadeAnim.setValue(1);
      return;
    }
    Animated.timing(fadeAnim, {
      toValue: 1,
      duration: 600,
      delay: nudge ? 200 : 400,
      useNativeDriver: true,
    }).start();
  }, [fadeAnim, nudge, reduced]);

  const prompts: StarterPrompt[] = pickPrompts(nudge ? 3 : 5, seed);

  if (nudge) {
    // Compact nudge shown after silence
    return (
      <Animated.View style={{ opacity: fadeAnim }}>
        <View className="mx-4 mb-3 bg-surface-2 border-2 border-line rounded-3xl px-4 py-3">
          <Text variant="overline" tone="secondary" className="mb-2">{t('chat.starter.nudgeTitle')}</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false}>
            <View className="flex-row" style={{ gap: 8 }}>
              {prompts.map((p) => (
                <PromptChip key={p.id} p={p} onSelect={onSelect} />
              ))}
            </View>
          </ScrollView>
        </View>
      </Animated.View>
    );
  }

  // Full empty state
  return (
    <Animated.View style={{ opacity: fadeAnim, flex: 1 }}>
      <ScrollView contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', paddingHorizontal: 20, paddingVertical: 16 }}>
        <EmptyState
          title={t('chat.starter.title')}
          body={t('chat.starter.body')}
          art={<PairMark seed={seed} size={96} />}
        />
        <Text variant="overline" tone="secondary" className="text-center mb-3">{t('chat.starter.orPrompt')}</Text>
        <View style={{ gap: 8 }}>
          {prompts.map((p) => (
            <PromptChip key={p.id} p={p} onSelect={onSelect} wide />
          ))}
        </View>
      </ScrollView>
    </Animated.View>
  );
}
