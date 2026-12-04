import React, { useEffect, useRef } from 'react';
import { Animated, View } from 'react-native';
import { Card, StatTile, Text } from '@/components/ui';
import { useReducedMotion } from '@/hooks/useReducedMotion';
import { ease } from '@/lib/motion';
import type { JourneySummary } from '@/lib/graduation';
import { t, TranslationKey } from '@/lib/i18n';

const fmt = (iso: string) => new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' });

/** A timeline row that eases in with a stagger; static under reduced motion. */
function Step({ index, last, title, date }: { index: number; last: boolean; title: string; date: string }) {
  const reduced = useReducedMotion();
  const v = useRef(new Animated.Value(reduced ? 1 : 0)).current;
  useEffect(() => {
    if (reduced) { v.setValue(1); return; }
    const a = Animated.timing(v, { toValue: 1, duration: 450, delay: 150 + index * 160, easing: ease.out, useNativeDriver: true });
    a.start();
    return () => a.stop();
  }, [reduced, v, index]);
  return (
    <Animated.View
      accessible
      accessibilityLabel={`${title}, ${date}`}
      className="flex-row"
      style={{ opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [10, 0] }) }] }}
    >
      <View className="items-center mr-3" style={{ width: 16 }}>
        <View className="w-4 h-4 rounded-full bg-accent border-2 border-line mt-1" />
        {!last && <View className="flex-1 w-0.5 bg-line" style={{ minHeight: 28 }} />}
      </View>
      <View className="flex-1 pb-4">
        <Text variant="bodyBold">{title}</Text>
        <Text variant="caption" tone="secondary">{date}</Text>
      </View>
    </Animated.View>
  );
}

/** "Your Penn Pal journey": warm stat tiles + milestone timeline. Counts and dates only. */
export function GraduationJourney({ summary }: { summary: JourneySummary }) {
  const milestones = summary.milestones ?? [];
  const steps: { key: string; title: string; date: string }[] = [];
  if (summary.started_on) steps.push({ key: 'start', title: t('graduation.started', { date: fmt(summary.started_on) }), date: '' });
  for (const m of milestones) {
    steps.push({ key: m.key, title: t(`graduation.milestones.${m.key}` as TranslationKey), date: fmt(m.at) });
  }
  const hasMessages = (summary.messages_sent ?? 0) + (summary.messages_received ?? 0) > 0;

  return (
    <View testID="graduation-journey">
      <Card tone="butter" className="mb-4">
        <View className="p-4">
          {summary.pair_active === false ? (
            <Text variant="footnote" tone="inherit" className="text-ink font-body mb-3">{t('graduation.ended')}</Text>
          ) : null}
          <View className="flex-row flex-wrap" style={{ gap: 8 }}>
            <StatTile label={t('graduation.stats.days')} value={summary.days_together ?? 0} accent />
            <StatTile label={t('graduation.stats.sent')} value={summary.messages_sent ?? 0} />
            <StatTile label={t('graduation.stats.received')} value={summary.messages_received ?? 0} />
          </View>
          {hasMessages ? (
            <View className="flex-row flex-wrap mt-2" style={{ gap: 8 }}>
              <StatTile label={t('graduation.stats.exchanges')} value={summary.exchanges ?? 0} />
              <StatTile label={t('graduation.stats.streak')} value={summary.longest_reply_streak_days ?? 0} />
            </View>
          ) : null}
          {(summary.silence_gaps_survived ?? 0) > 0 ? (
            <Text variant="footnote" tone="inherit" className="text-ink font-body mt-3">
              {t('graduation.silenceNote', { days: summary.longest_silence_days ?? 0 })}
            </Text>
          ) : null}
        </View>
      </Card>

      <Text variant="title" className="mb-3" accessibilityRole="header">{t('graduation.milestones.title')}</Text>
      {steps.map((s, i) => (
        <Step key={s.key} index={i} last={i === steps.length - 1} title={s.title} date={s.date} />
      ))}
      {milestones.length === 0 ? (
        <Text variant="footnote" tone="secondary" className="mb-3">{t('graduation.milestones.none')}</Text>
      ) : null}

      {(summary.earlier_pairs ?? 0) > 0 ? (
        <Text variant="footnote" tone="secondary" className="mt-2">
          {t('graduation.earlier', { pairs: summary.earlier_pairs, messages: summary.earlier_pairs_messages ?? 0 })}
        </Text>
      ) : null}
      <Text variant="caption" tone="secondary" className="mt-3">{t('graduation.privacy')}</Text>
    </View>
  );
}
