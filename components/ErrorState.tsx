import React from 'react';
import { View } from 'react-native';
import { Text, Button, Icon } from '@/components/ui';
import { t } from '@/lib/i18n';

interface ErrorStateProps {
  title?: string;
  message?: string;
  retryLabel?: string;
  onRetry?: () => void;
}

/** Full-area error with a calm icon, announced to screen readers, and an optional retry. */
export function ErrorState({ title, message, retryLabel, onRetry }: ErrorStateProps) {
  const heading = title ?? t('errorState.title');
  const body = message ?? t('errorState.message');
  return (
    <View className="flex-1 items-center justify-center px-8">
      <View
        accessible
        accessibilityRole="alert"
        accessibilityLiveRegion="assertive"
        accessibilityLabel={`${heading}. ${body}`}
        className="items-center"
      >
        <View className="w-16 h-16 rounded-full bg-danger-soft border-[2.5px] border-line items-center justify-center mb-5">
          <Icon name="alert" size={28} color="ink" />
        </View>
        <Text variant="title" className="text-center mb-2" accessibilityRole="header">{heading}</Text>
        <Text variant="body" tone="secondary" className="text-center mb-6">{body}</Text>
      </View>
      {onRetry ? (
        <View className="self-stretch">
          <Button label={retryLabel ?? t('errorState.retry')} variant="secondary" leftIcon="refresh" onPress={onRetry} />
        </View>
      ) : null}
    </View>
  );
}
