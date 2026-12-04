import React from 'react';
import { Pressable, View } from 'react-native';
import { Text } from './Text';
import { Icon } from './Icon';

/** Single-choice filter row (radio group). 44pt targets; selection shown by fill + check, not colour alone. */
export function ChoiceRow<K extends string>({
  items, value, onChange, label,
}: { items: { key: K; label: string }[]; value: K; onChange: (k: K) => void; label: string }) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label} className="flex-row gap-x-2">
      {items.map((it) => {
        const on = it.key === value;
        return (
          <Pressable
            key={it.key}
            onPress={() => onChange(it.key)}
            accessibilityRole="radio"
            accessibilityState={{ selected: on, checked: on }}
            accessibilityLabel={it.label}
            className={`min-h-touch px-4 rounded-full items-center justify-center flex-row border-2 ${on ? 'bg-accent-soft border-accent' : 'border-transparent'}`}
          >
            {on ? <View className="mr-1"><Icon name="check" size={14} color="accent" /></View> : null}
            <Text variant="footnote" tone={on ? 'accent' : 'secondary'}>{it.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}
