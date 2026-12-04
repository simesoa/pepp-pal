import React from 'react';
import { Pressable, Switch, View } from 'react-native';
import { Text } from './Text';
import { Icon, IconName } from './Icon';
import { Card } from './Card';
import { useTheme } from '@/lib/theme/ThemeContext';
import { palettes } from '@/lib/theme/theme';

export interface ListRowProps {
  title: string;
  subtitle?: string;
  icon?: IconName;
  /** Colour of the icon tile. */
  tile?: 'butter' | 'mint' | 'pink' | 'accentSoft' | 'danger';
  /** Right side: chevron when onPress is set (default), or a switch / value. */
  switchValue?: boolean;
  onSwitchChange?: (v: boolean) => void;
  value?: string;
  destructive?: boolean;
  onPress?: () => void;
  last?: boolean;
  testID?: string;
}

const tileBg = { butter: 'bg-butter', mint: 'bg-mint', pink: 'bg-pink', accentSoft: 'bg-accent-soft', danger: 'bg-danger-soft' } as const;

export function ListRow({
  title, subtitle, icon, tile = 'accentSoft', switchValue, onSwitchChange, value, destructive, onPress, last, testID,
}: ListRowProps) {
  const { colors } = useTheme();
  const isSwitch = switchValue !== undefined;
  const a11yLabel = [title, subtitle, value].filter(Boolean).join(', ');
  const body = (
    <View className={`flex-row items-center px-4 py-3 min-h-[56px] ${last ? '' : 'border-b-2 border-line'}`}>
      {icon ? (
        <View className={`${tileBg[destructive ? 'danger' : tile]} w-9 h-9 rounded-xl border-[2.5px] border-line items-center justify-center mr-3`}>
          <Icon name={icon} size={18} color={destructive ? 'danger' : 'ink'} />
        </View>
      ) : null}
      <View className="flex-1">
        <Text variant="bodyBold" tone={destructive ? 'danger' : 'primary'}>{title}</Text>
        {subtitle ? <Text variant="caption" tone="secondary">{subtitle}</Text> : null}
      </View>
      {isSwitch ? (
        <Switch
          value={switchValue}
          onValueChange={onSwitchChange}
          accessibilityLabel={title}
          trackColor={{ false: colors['field-border'], true: colors.accent }}
          thumbColor={palettes.light.surface}
        />
      ) : value ? (
        <Text variant="footnote" tone="secondary" className="ml-2">{value}</Text>
      ) : null}
      {onPress && !isSwitch ? <View className="ml-2"><Icon name="chevronRight" size={18} color="text-2" /></View> : null}
    </View>
  );
  if (!onPress || isSwitch) return <View testID={testID} accessible={!isSwitch} accessibilityLabel={isSwitch ? undefined : a11yLabel}>{body}</View>;
  return (
    <Pressable testID={testID} onPress={onPress} accessibilityRole="button" accessibilityLabel={a11yLabel} className="min-h-touch">
      {body}
    </Pressable>
  );
}

/** Rounded card wrapping ListRows; marks the last child so the divider is dropped. */
export function ListGroup({ title, children }: { title?: string; children: React.ReactNode }) {
  const kids = React.Children.toArray(children).filter(Boolean);
  return (
    <View className="mb-5">
      {title ? <Text variant="overline" tone="secondary" className="mb-2 ml-2">{title}</Text> : null}
      <Card>
        {kids.map((child, i) =>
          React.isValidElement(child) ? React.cloneElement(child as React.ReactElement<ListRowProps>, { last: i === kids.length - 1 }) : child,
        )}
      </Card>
    </View>
  );
}
