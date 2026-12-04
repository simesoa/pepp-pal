import React, { useEffect, useRef } from 'react';
import { Animated, Pressable, View } from 'react-native';
import { Text } from './Text';
import { HardShadow } from './HardShadow';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import { useTheme } from '@/lib/theme/ThemeContext';
import { t } from '@/lib/i18n';

export type BubbleStatus = 'sent' | 'pending' | 'failed' | 'deleted';
export type GroupPosition = 'single' | 'first' | 'middle' | 'last';

export interface BubbleProps {
  text: string;
  isSelf: boolean;
  status?: BubbleStatus;
  groupPosition?: GroupPosition;
  /** Pre-formatted time (e.g. "9:41 PM"); shown on single/last bubbles. */
  time?: string;
  edited?: boolean;
  onRetry?: () => void;
  onLongPress?: () => void;
  testID?: string;
}

/**
 * Chat bubble variants (Sunroom: chunky outline + hard shadow).
 *  sent/self = butter, sent/them = lilac; pending = faded + "Sending…" text;
 *  failed = dashed + tap-to-retry (whole bubble is a button); deleted = outline only, italic.
 * State is always carried by text, never opacity/colour alone.
 */
export function MessageBubble({ text, isSelf, status = 'sent', groupPosition = 'single', time, edited, onRetry, onLongPress, testID }: BubbleProps) {
  const reduced = useReducedMotion();
  const pop = useRef(new Animated.Value(reduced ? 1 : 0.92)).current;
  useEffect(() => {
    if (!reduced) Animated.spring(pop, { toValue: 1, friction: 5, tension: 160, useNativeDriver: true }).start();
  }, [pop, reduced]);

  const showLabel = groupPosition === 'single' || groupPosition === 'first';
  const showMeta = groupPosition === 'single' || groupPosition === 'last';
  const who = isSelf ? t('ui.message.you') : t('ui.message.them');
  const deleted = status === 'deleted';
  const failed = status === 'failed';
  const pending = status === 'pending';

  // Tail corner on the last bubble of a group.
  const tail = showMeta ? (isSelf ? 'rounded-br-md' : 'rounded-bl-md') : '';
  const fill = deleted ? 'bg-transparent' : isSelf ? 'bg-bubble-me' : 'bg-bubble-them';
  const border = failed || deleted ? 'border-dashed' : '';
  const ink = deleted ? 'text-secondary' : isSelf ? 'text-on-bubble-me' : 'text-on-bubble-them';

  const bubble = (
    <HardShadow radius={22} flat={deleted || failed || pending}>
      <View className={`${fill} ${border} ${tail} border-[2.5px] border-line rounded-[22px] px-4 py-2.5`} style={{ opacity: pending ? 0.65 : 1 }}>
        <Text variant="body" tone="inherit" className={`${ink} font-body-bold text-chat ${deleted ? 'italic' : ''}`}>
          {deleted ? t('ui.message.deleted') : text}
        </Text>
      </View>
    </HardShadow>
  );

  const a11y = deleted
    ? `${who}: ${t('ui.message.deleted')}`
    : `${who}: ${text}${edited ? `, ${t('ui.message.edited')}` : ''}${pending ? `, ${t('ui.message.sending')}` : ''}${time && showMeta ? `, ${time}` : ''}`;

  return (
    <View
      testID={testID}
      className={`max-w-[80%] mb-1 ${isSelf ? 'self-end items-end' : 'self-start items-start'} ${showMeta ? 'mb-3' : ''}`}
    >
      {/* Animated.View ignores className, so layout classes live on the plain View above. */}
      <Animated.View style={{ transform: [{ scale: pop }], alignItems: isSelf ? 'flex-end' : 'flex-start' }}>
      {showLabel ? <Text variant="caption" tone="secondary" className="mb-1 px-1">{who}</Text> : null}
      {failed ? (
        <Pressable onPress={onRetry} accessibilityRole="button" accessibilityLabel={`${a11y}. ${t('ui.message.failedA11y')}`} className="min-h-touch justify-center">
          {bubble}
        </Pressable>
      ) : (
        <Pressable onLongPress={onLongPress} disabled={!onLongPress} accessibilityRole="text" accessibilityLabel={a11y} accessible className="min-h-touch">
          {bubble}
        </Pressable>
      )}
      {failed ? <Text variant="caption" tone="danger" className="mt-1 px-1">{t('ui.message.failed')}</Text> : null}
      {pending ? <Text variant="caption" tone="secondary" className="mt-1 px-1">{t('ui.message.sending')}</Text> : null}
      {showMeta && !failed && !pending && (time || edited) ? (
        <Text variant="caption" tone="secondary" className="mt-1 px-1">{[time, edited ? t('ui.message.edited') : null].filter(Boolean).join(' · ')}</Text>
      ) : null}
      </Animated.View>
    </View>
  );
}

export function DayDivider({ label }: { label: string }) {
  return (
    <View className="items-center my-3" accessibilityRole="header">
      <View className="bg-surface-2 border-2 border-line rounded-full px-3 py-1"><Text variant="caption" tone="secondary">{label}</Text></View>
    </View>
  );
}

/** Three bouncing dots; static + text-only under reduced motion. */
export function TypingIndicator() {
  const reduced = useReducedMotion();
  const { colors } = useTheme();
  const dots = useRef([0, 1, 2].map(() => new Animated.Value(0))).current;
  useEffect(() => {
    if (reduced) return;
    const loops = dots.map((v, i) => Animated.loop(Animated.sequence([
      Animated.delay(i * 150),
      Animated.timing(v, { toValue: -5, duration: 280, useNativeDriver: true }),
      Animated.timing(v, { toValue: 0, duration: 280, useNativeDriver: true }),
      Animated.delay(400 - i * 150),
    ])));
    loops.forEach((l) => l.start());
    return () => loops.forEach((l) => l.stop());
  }, [reduced, dots]);
  return (
    <View accessibilityLiveRegion="polite" accessibilityLabel={t('ui.message.typing')} className="flex-row items-center self-start ml-1 mb-2">
      {dots.map((v, i) => <Animated.View key={i} style={{ width: 8, height: 8, borderRadius: 4, marginRight: 4, backgroundColor: colors['text-2'], transform: [{ translateY: v }] }} />)}
    </View>
  );
}

export function SystemNote({ text }: { text: string }) {
  return <View className="items-center my-2 px-6"><Text variant="caption" tone="secondary" className="text-center">{text}</Text></View>;
}
