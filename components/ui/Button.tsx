import React, { useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { Text } from './Text';
import { HardShadow } from './HardShadow';
import { Icon, IconName } from './Icon';
import { useTheme } from '@/lib/theme/ThemeContext';

export type ButtonVariant = 'primary' | 'butter' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'md' | 'lg';

const bg: Record<ButtonVariant, string> = {
  primary: 'bg-accent', butter: 'bg-butter', secondary: 'bg-surface', ghost: 'bg-transparent', danger: 'bg-danger',
};

export interface ButtonProps {
  label: string;
  onPress?: () => void;
  variant?: ButtonVariant;
  size?: ButtonSize;
  loading?: boolean;
  disabled?: boolean;
  leftIcon?: IconName;
  fullWidth?: boolean;
  accessibilityHint?: string;
  testID?: string;
}

export function Button({
  label, onPress, variant = 'primary', size = 'md', loading = false, disabled = false,
  leftIcon, fullWidth = true, accessibilityHint, testID,
}: ButtonProps) {
  const { colors } = useTheme();
  const [pressed, setPressed] = useState(false);
  const inactive = disabled || loading;
  const ghost = variant === 'ghost';
  const fg = variant === 'primary' ? 'on-accent' : variant === 'danger' ? 'on-danger' : variant === 'butter' ? 'ink' : 'text';
  const textTone = variant === 'primary' ? 'onAccent' : 'inherit';
  const textClass = variant === 'danger' ? 'text-on-danger' : variant === 'butter' ? 'text-ink' : variant === 'secondary' || ghost ? 'text-primary' : '';

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={accessibilityHint}
      accessibilityState={{ disabled: inactive, busy: loading }}
      disabled={inactive}
      onPress={onPress}
      onPressIn={() => setPressed(true)}
      onPressOut={() => setPressed(false)}
      style={{ alignSelf: fullWidth ? 'stretch' : 'flex-start', opacity: disabled ? 0.5 : 1 }}
    >
      <HardShadow flat={ghost} radius={20} pressed={pressed}>
        <View
          className={`${bg[variant]} ${ghost ? '' : 'border-[2.5px] border-line'} rounded-[20px] min-h-touch flex-row items-center justify-center px-5 ${size === 'lg' ? 'py-4' : 'py-3'}`}
        >
          {loading ? (
            <ActivityIndicator color={colors[fg]} />
          ) : (
            <>
              {leftIcon ? <View className="mr-2"><Icon name={leftIcon} size={20} color={fg} /></View> : null}
              <Text variant="bodyBold" tone={textTone} className={`${size === 'lg' ? 'text-[17px]' : ''} ${textClass} text-center`}>
                {label}
              </Text>
            </>
          )}
        </View>
      </HardShadow>
    </Pressable>
  );
}
