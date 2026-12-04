import React from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Text } from './Text';
import { Icon } from './Icon';
import { Pressable } from 'react-native';
import { t } from '@/lib/i18n';

export interface ScreenProps {
  children: React.ReactNode;
  /** Wrap content in a ScrollView. */
  scroll?: boolean;
  /** Resize for the keyboard (forms, chat). */
  keyboard?: boolean;
  /** Horizontal padding (default 20). */
  padded?: boolean;
  testID?: string;
}

/** Themed safe-area page. On wide web, content is centred at max 480px (phone layout is the target). */
export function Screen({ children, scroll = false, keyboard = false, padded = true, testID }: ScreenProps) {
  const inner = scroll ? (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerClassName={padded ? 'px-5 pb-8' : 'pb-8'} className="flex-1">
      {children}
    </ScrollView>
  ) : (
    <View className={`flex-1 ${padded ? 'px-5' : ''}`}>{children}</View>
  );
  const body = keyboard ? (
    <KeyboardAvoidingView className="flex-1" behavior={Platform.OS === 'ios' ? 'padding' : undefined}>{inner}</KeyboardAvoidingView>
  ) : inner;
  return (
    <SafeAreaView testID={testID} className="flex-1 bg-bg">
      <View className="flex-1 w-full self-center" style={{ maxWidth: 480 }}>{body}</View>
    </SafeAreaView>
  );
}

export interface ScreenHeaderProps {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  /** Right-aligned actions (icon buttons etc.). */
  right?: React.ReactNode;
  /** Leading node (e.g. PairMark) shown before the title. */
  leading?: React.ReactNode;
  size?: 'small' | 'large';
}

export function ScreenHeader({ title, subtitle, onBack, right, leading, size = 'small' }: ScreenHeaderProps) {
  // Very narrow viewports (e.g. 200% browser zoom on a phone-width window): drop the large title
  // a step so words don't break mid-word.
  const { width } = useWindowDimensions();
  const large = size === 'large' && width >= 320;
  return (
    <View className="flex-row items-center py-3 min-h-[56px]">
      {onBack ? (
        <Pressable onPress={onBack} accessibilityRole="button" accessibilityLabel={t('common.back')} className="min-w-touch min-h-touch items-center justify-center -ml-2 mr-1">
          <Icon name="back" />
        </Pressable>
      ) : null}
      {leading ? <View className="mr-3">{leading}</View> : null}
      <View className="flex-1">
        <Text variant={large ? 'display' : 'title'} numberOfLines={large ? undefined : 3}>{title}</Text>
        {subtitle ? <Text variant="caption" tone="secondary">{subtitle}</Text> : null}
      </View>
      {right ? <View className="flex-row items-center">{right}</View> : null}
    </View>
  );
}
