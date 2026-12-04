import React from 'react';
import { View } from 'react-native';
import { PairMark, SchoolBadge, Text } from '@/components/ui';
import { markSeed, PartnerCard } from '@/lib/alias';
import { t } from '@/lib/i18n';

/**
 * Identity block of the chat header: the partner's generated alias + mark and,
 * only when the server says both of you opted in (and the school is large
 * enough), a school monogram badge + label. Everything comes from
 * get_partner_card(); nothing here can reach a real name, email or id.
 */
export function PartnerHeader({ pairId, card }: { pairId: string | null; card: PartnerCard | null }) {
  const alias = card?.alias ?? null;
  const school = card?.school ?? null;
  const subtitle = school ? school.label : t('chat.header.subtitle');
  return (
    <>
      <View className="mr-3">
        <PairMark
          seed={markSeed(card?.mark, pairId ?? 'default')}
          size={40}
          label={alias ? t('identity.header.markLabel', { alias }) : undefined}
        />
      </View>
      <View className="flex-1 pr-2">
        <View className="flex-row items-center" style={{ gap: 6 }}>
          <Text variant="bodyBold" numberOfLines={1} accessibilityRole="header" className="flex-shrink">
            {alias ?? t('chat.header.title')}
          </Text>
          {school ? <SchoolBadge monogram={school.monogram} label={t('identity.header.schoolLabel', { school: school.label })} size={20} /> : null}
        </View>
        <Text variant="caption" tone="secondary" numberOfLines={1}>{subtitle}</Text>
      </View>
    </>
  );
}
