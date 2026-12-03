import React from 'react';
import { View } from 'react-native';
import { Text } from './Text';
import { Button } from './Button';
import { PairMark } from './PairMark';

export interface EmptyStateProps {
  title: string;
  body?: string;
  /** Decorative node above the title; defaults to a PairMark. */
  art?: React.ReactNode;
  actionLabel?: string;
  onAction?: () => void;
}

export function EmptyState({ title, body, art, actionLabel, onAction }: EmptyStateProps) {
  return (
    <View className="items-center px-8 py-10" accessible accessibilityLabel={[title, body].filter(Boolean).join('. ')}>
      <View className="mb-6">{art ?? <PairMark seed="empty" size={96} />}</View>
      <Text variant="title" className="text-center">{title}</Text>
      {body ? <Text variant="body" tone="secondary" className="text-center mt-2">{body}</Text> : null}
      {actionLabel && onAction ? <View className="mt-6 self-stretch"><Button label={actionLabel} onPress={onAction} /></View> : null}
    </View>
  );
}
