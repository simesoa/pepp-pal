import React from 'react';
import { Pressable, View } from 'react-native';
import { Input, Text } from '@/components/ui';
import { Icon } from '@/components/ui/Icon';
import { t } from '@/lib/i18n';
import { AnswerProblem, AnswerValue, MAX_FREE_TEXT, SurveyQuestion as Q } from '@/lib/surveys';

interface Props { q: Q; value: AnswerValue | undefined; onChange: (v: AnswerValue | undefined) => void; problem?: AnswerProblem }

/** One check-in question: scale (radio row), choice (radio list) or free text with a no-personal-info note. */
export function SurveyQuestion({ q, value, onChange, problem }: Props) {
  const err = problem ? t(`research.checkin.errors.${problem}` as const) : null;
  const header = (
    <View className="mb-2">
      <Text variant="bodyBold" accessibilityRole="header">{q.prompt}</Text>
      <Text variant="caption" tone="secondary">{q.required ? t('research.checkin.required') : t('research.checkin.optional')}</Text>
    </View>
  );

  if (q.type === 'text') {
    return (
      <View className="mb-5">
        {header}
        <Text variant="caption" tone="secondary" className="mb-2">{t('research.checkin.textNote')}</Text>
        <Input
          label={q.prompt}
          value={typeof value === 'string' ? value : ''}
          onChangeText={(s) => onChange(s)}
          multiline
          maxLength={MAX_FREE_TEXT}
          error={err ?? undefined}
        />
      </View>
    );
  }

  const items: { key: string | number; label: string; a11y: string }[] =
    q.type === 'scale'
      ? Array.from({ length: q.max - q.min + 1 }, (_, i) => q.min + i).map((n) => ({
          key: n, label: String(n), a11y: t('research.checkin.scaleA11y', { prompt: q.prompt, value: n, max: q.max }),
        }))
      : q.options.map((o) => ({ key: o.value, label: o.label, a11y: t('research.checkin.choiceA11y', { prompt: q.prompt, label: o.label }) }));

  return (
    <View className="mb-5">
      {header}
      <View accessibilityRole="radiogroup" accessibilityLabel={q.prompt} className={q.type === 'scale' ? 'flex-row flex-wrap' : ''} style={{ gap: 8 }}>
        {items.map((it) => {
          const on = value === it.key;
          return (
            <Pressable
              key={String(it.key)}
              onPress={() => onChange(on && !q.required ? undefined : it.key)}
              accessibilityRole="radio"
              accessibilityState={{ selected: on, checked: on }}
              accessibilityLabel={it.a11y}
              className={`min-h-touch min-w-touch px-4 rounded-2xl items-center justify-center flex-row border-2 ${on ? 'bg-accent-soft border-accent' : 'bg-surface border-field-border'}`}
            >
              {on ? <View className="mr-1"><Icon name="check" size={14} color="accent" /></View> : null}
              <Text variant="footnote" tone={on ? 'accent' : 'primary'}>{it.label}</Text>
            </Pressable>
          );
        })}
      </View>
      {q.type === 'scale' && (q.min_label || q.max_label) ? (
        <View className="flex-row justify-between mt-1">
          <Text variant="caption" tone="secondary">{q.min_label ?? ''}</Text>
          <Text variant="caption" tone="secondary">{q.max_label ?? ''}</Text>
        </View>
      ) : null}
      {err ? <Text variant="caption" tone="danger" accessibilityRole="alert" className="mt-1">{err}</Text> : null}
    </View>
  );
}
