/**
 * Admin-local presentation primitives (calm/flat treatment).
 * Kept local to the admin track; candidates for consolidation into components/ui.
 */
import React from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { Text } from '@/components/ui';
import { Icon, IconName } from '@/components/ui/Icon';
import { useTheme } from '@/lib/theme/ThemeContext';
import { t } from '@/lib/i18n';

/** Top bar: back, centred title, trailing actions. Flat, bottom divider. */
export function AdminHeader({
  title, onBack, right,
}: { title: string; onBack: () => void; right?: React.ReactNode }) {
  return (
    <View className="flex-row items-center py-1 border-b border-border">
      <Pressable
        onPress={onBack}
        accessibilityRole="button"
        accessibilityLabel={t('admin.common.back')}
        className="min-w-touch min-h-touch items-center justify-center -ml-2"
      >
        <Icon name="back" />
      </Pressable>
      <Text variant="title" numberOfLines={1} className="flex-1 ml-1">{title}</Text>
      <View className="flex-row items-center">{right}</View>
    </View>
  );
}

/** Compact text/icon action with a 44pt target. */
export function LinkButton({
  label, onPress, icon, tone = 'accent', accessibilityLabel, disabled,
}: {
  label: string; onPress: () => void; icon?: IconName; tone?: 'accent' | 'secondary';
  accessibilityLabel?: string; disabled?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!disabled }}
      className="min-h-touch px-2 flex-row items-center justify-center"
      style={{ opacity: disabled ? 0.5 : 1 }}
    >
      {icon ? <View className="mr-1"><Icon name={icon} size={16} color={tone === 'accent' ? 'accent' : 'text-2'} /></View> : null}
      <Text variant="footnote" tone={tone === 'accent' ? 'accent' : 'secondary'}>{label}</Text>
    </Pressable>
  );
}

export type ActionTone = 'neutral' | 'danger' | 'success';
const toneBox: Record<ActionTone, string> = {
  neutral: 'bg-surface border-field-border',
  danger: 'bg-danger-soft border-danger',
  success: 'bg-success-soft border-success',
};

/** Flat outlined action button (no hard shadow), 44pt tall. */
export function ActionButton({
  label, onPress, tone = 'neutral', disabled, accessibilityLabel, grow,
}: {
  label: string; onPress: () => void; tone?: ActionTone; disabled?: boolean;
  accessibilityLabel?: string; grow?: boolean;
}) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!disabled }}
      className={`${toneBox[tone]} border-2 rounded-xl min-h-touch px-4 items-center justify-center ${grow ? 'flex-1' : ''}`}
      style={{ opacity: disabled ? 0.5 : 1 }}
    >
      <Text variant="footnote" tone={tone === 'danger' ? 'danger' : tone === 'success' ? 'success' : 'primary'}>{label}</Text>
    </Pressable>
  );
}

export type PillTone = 'open' | 'neutral' | 'danger' | 'success' | 'accent';
const pillBox: Record<PillTone, string> = {
  open: 'bg-warning-soft', neutral: 'bg-surface-2', danger: 'bg-danger-soft',
  success: 'bg-success-soft', accent: 'bg-accent-soft',
};
const pillText: Record<PillTone, string> = {
  open: 'text-warning', neutral: 'text-secondary', danger: 'text-danger',
  success: 'text-success', accent: 'text-accent',
};

/** Status label. Meaning is always in the text, colour is secondary. */
export function Pill({ label, tone = 'neutral' }: { label: string; tone?: PillTone }) {
  return (
    <View className={`${pillBox[tone]} rounded-md px-2 py-0.5 self-start`}>
      <Text variant="caption" tone="inherit" className={`${pillText[tone]} uppercase tracking-wider`}>{label}</Text>
    </View>
  );
}

/** Flat panel with optional overline title and trailing action. */
export function Panel({
  title, right, children, className = '',
}: { title?: string; right?: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <View className={`bg-surface border-2 border-border rounded-2xl p-4 mb-3 ${className}`}>
      {title || right ? (
        <View className="flex-row items-center justify-between mb-2 min-h-[24px]">
          {title ? <Text variant="overline" tone="secondary" accessibilityRole="header" className="flex-1">{title}</Text> : <View />}
          {right}
        </View>
      ) : null}
      {children}
    </View>
  );
}

export function CenterLoading({ label }: { label: string }) {
  const { colors } = useTheme();
  return (
    <View className="flex-1 items-center justify-center" accessibilityRole="progressbar" accessibilityLabel={label}>
      <ActivityIndicator color={colors.accent} />
    </View>
  );
}

export function Empty({ title, body }: { title: string; body?: string }) {
  return (
    <View className="items-center py-14 px-6" accessible accessibilityLabel={[title, body].filter(Boolean).join('. ')}>
      <View className="w-12 h-12 rounded-full bg-surface-2 items-center justify-center mb-3">
        <Icon name="check" size={22} color="text-2" />
      </View>
      <Text variant="bodyBold" className="text-center">{title}</Text>
      {body ? <Text variant="footnote" tone="secondary" className="text-center mt-1 font-body">{body}</Text> : null}
    </View>
  );
}

/** Two-option (or n) filter row, 44pt targets, selected shown by fill + text weight. */
export function FilterRow<K extends string>({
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

export function formatDate(iso: string) {
  return new Date(iso).toLocaleDateString([], { month: 'short', day: 'numeric', year: '2-digit' });
}
export function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}
