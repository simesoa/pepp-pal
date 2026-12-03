import React from 'react';
import { Pressable, View } from 'react-native';
import { Text } from './Text';
import { Icon, IconName } from './Icon';
import { t } from '@/lib/i18n';

export type BannerTone = 'info' | 'warning' | 'danger' | 'success';
const cfg: Record<BannerTone, { bg: string; icon: IconName; label: string }> = {
  info: { bg: 'bg-accent-soft', icon: 'info', label: 'Info' },
  warning: { bg: 'bg-warning-soft', icon: 'alert', label: 'Warning' },
  danger: { bg: 'bg-danger-soft', icon: 'alert', label: 'Error' },
  success: { bg: 'bg-success-soft', icon: 'check', label: 'Success' },
};

export interface BannerProps {
  tone?: BannerTone;
  title?: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
  onDismiss?: () => void;
  testID?: string;
}

/** Inline, persistent notice. Tone is conveyed by icon + text prefix for screen readers, not colour alone. */
export function Banner({ tone = 'info', title, message, actionLabel, onAction, onDismiss, testID }: BannerProps) {
  const c = cfg[tone];
  return (
    <View
      testID={testID}
      accessibilityRole={tone === 'danger' ? 'alert' : undefined}
      accessibilityLiveRegion={tone === 'danger' ? 'assertive' : 'polite'}
      className={`${c.bg} border-[2.5px] border-line rounded-[20px] p-3.5 flex-row`}
    >
      <View className="mr-3 mt-0.5"><Icon name={c.icon} size={20} color="ink" /></View>
      <View className="flex-1">
        <Text variant="footnote" tone="inherit" className="text-ink">{title ?? c.label}</Text>
        <Text variant="footnote" tone="inherit" className="text-ink font-body">{message}</Text>
        {actionLabel && onAction ? (
          <Pressable onPress={onAction} accessibilityRole="button" accessibilityLabel={actionLabel} className="min-h-touch justify-center self-start">
            <Text variant="footnote" tone="inherit" className="text-ink underline">{actionLabel}</Text>
          </Pressable>
        ) : null}
      </View>
      {onDismiss ? (
        <Pressable onPress={onDismiss} accessibilityRole="button" accessibilityLabel={t('ui.banner.dismiss')} className="min-w-touch min-h-touch items-center justify-center -mr-2 -mt-2">
          <Icon name="close" size={18} color="ink" />
        </Pressable>
      ) : null}
    </View>
  );
}
