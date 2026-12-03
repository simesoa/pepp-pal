import React from 'react';
import { Pressable, View } from 'react-native';
import { Text } from './Text';

export interface TabItem<K extends string = string> { key: K; label: string; badge?: number }

/** Segmented control (admin: stats / reports / users; any 2–4 way switch). */
export function Tabs<K extends string>({ items, value, onChange }: { items: TabItem<K>[]; value: K; onChange: (k: K) => void }) {
  return (
    <View accessibilityRole="tablist" className="flex-row bg-surface-2 border-[2.5px] border-line rounded-[20px] p-1">
      {items.map((it) => {
        const active = it.key === value;
        return (
          <Pressable
            key={it.key}
            onPress={() => onChange(it.key)}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={it.badge ? `${it.label}, ${it.badge}` : it.label}
            className={`flex-1 min-h-touch rounded-2xl items-center justify-center flex-row ${active ? 'bg-accent' : ''}`}
          >
            <Text variant="footnote" tone="inherit" className={active ? 'text-on-accent' : 'text-secondary'}>{it.label}</Text>
            {it.badge ? (
              <View className={`ml-1.5 min-w-[20px] h-5 px-1 rounded-full items-center justify-center ${active ? 'bg-butter' : 'bg-accent'}`}>
                <Text variant="caption" tone="inherit" className={active ? 'text-ink' : 'text-on-accent'}>{it.badge}</Text>
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}
