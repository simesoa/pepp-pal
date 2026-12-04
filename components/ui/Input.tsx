import React, { forwardRef, useState } from 'react';
import { Pressable, TextInput, TextInputProps, View } from 'react-native';
import { Text } from './Text';
import { Icon } from './Icon';
import { useTheme } from '@/lib/theme/ThemeContext';
import { t } from '@/lib/i18n';

export interface InputProps extends Omit<TextInputProps, 'style'> {
  label: string;
  hint?: string;
  error?: string;
  /** Adds a show/hide toggle; implies secureTextEntry until toggled. */
  password?: boolean;
  className?: string;
}

/** Labelled text field: label above, hint/error below, 3:1 boundary, visible focus state. */
export const Input = forwardRef<React.ElementRef<typeof TextInput>, InputProps>(function Input(
  { label, hint, error, password, multiline, className = '', accessibilityLabel, onFocus, onBlur, ...rest }, ref,
) {
  const { colors } = useTheme();
  const [focused, setFocused] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const border = error ? 'border-danger' : focused ? 'border-accent' : 'border-field-border';

  return (
    <View className={className}>
      <Text variant="footnote" className="mb-1.5">{label}</Text>
      <View className={`bg-surface rounded-field border-[2.5px] ${border} flex-row items-center px-4 min-h-[52px]`}>
        <TextInput
          ref={ref}
          accessibilityLabel={accessibilityLabel ?? label}
          accessibilityHint={error ?? hint}
          placeholderTextColor={colors['text-2']}
          selectionColor={colors.accent}
          secureTextEntry={password ? !revealed : rest.secureTextEntry}
          multiline={multiline}
          onFocus={(e) => { setFocused(true); onFocus?.(e); }}
          onBlur={(e) => { setFocused(false); onBlur?.(e); }}
          maxFontSizeMultiplier={2}
          className={`flex-1 font-body-bold text-body text-primary py-3 ${multiline ? 'min-h-[96px]' : ''}`}
          // minWidth: 0 lets the field shrink inside the flex row (web inputs default to ~20ch and overflow at narrow widths).
          style={[{ textAlignVertical: multiline ? 'top' : 'center', minWidth: 0 }, ({ outlineStyle: 'none' } as object)]}
          {...rest}
        />
        {password ? (
          <Pressable
            onPress={() => setRevealed((v) => !v)}
            accessibilityRole="button"
            accessibilityLabel={revealed ? t('ui.input.hidePassword') : t('ui.input.showPassword')}
            hitSlop={8}
            className="min-w-touch min-h-touch items-center justify-center -mr-3"
          >
            <Icon name={revealed ? 'eyeOff' : 'eye'} color="text-2" />
          </Pressable>
        ) : null}
      </View>
      {error ? (
        <Text variant="caption" tone="danger" className="mt-1.5" accessibilityLiveRegion="polite">{error}</Text>
      ) : hint ? (
        <Text variant="caption" tone="secondary" className="mt-1.5">{hint}</Text>
      ) : null}
    </View>
  );
});
