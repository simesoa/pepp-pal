import React from 'react';
import { View } from 'react-native';
import { Text } from './Text';
import { Button } from './Button';
import { PairMark } from './PairMark';
import { Icon } from './Icon';

export interface EmptyStateProps {
  title: string;
  body?: string;
  /** Decorative node above the title; defaults to a PairMark. */
  art?: React.ReactNode;
  actionLabel?: string;
  onAction?: () => void;
  /** Dense variant for lists/panels (icon tile instead of PairMark, smaller type). */
  compact?: boolean;
}

export function EmptyState({ title, body, art, actionLabel, onAction, compact }: EmptyStateProps) {
  if (compact) {
    return (
      <View className="items-center py-14 px-6" accessible accessibilityLabel={[title, body].filter(Boolean).join('. ')}>
        <View className="w-12 h-12 rounded-full bg-surface-2 items-center justify-center mb-3">
          {art ?? <Icon name="check" size={22} color="text-2" />}
        </View>
        <Text variant="bodyBold" className="text-center">{title}</Text>
        {body ? <Text variant="footnote" tone="secondary" className="text-center mt-1 font-body">{body}</Text> : null}
      </View>
    );
  }
  return (
    <View className="items-center px-8 py-10" accessible accessibilityLabel={[title, body].filter(Boolean).join('. ')}>
      <View className="mb-6">{art ?? <PairMark seed="empty" size={96} />}</View>
      <Text variant="title" className="text-center">{title}</Text>
      {body ? <Text variant="body" tone="secondary" className="text-center mt-2">{body}</Text> : null}
      {actionLabel && onAction ? <View className="mt-6 self-stretch"><Button label={actionLabel} onPress={onAction} /></View> : null}
    </View>
  );
}
