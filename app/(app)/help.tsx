import React, { useEffect, useState } from 'react';
import { Linking, Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { Card, Icon, ListRow, Screen, ScreenHeader, Section, Text } from '@/components/ui';
import { getSupportUnreadCount } from '@/lib/support';
import { t } from '@/lib/i18n';

const FAQ = [
  { id: 'anonymity', q: 'support.faq.anonymity.q', a: 'support.faq.anonymity.a' },
  { id: 'filter', q: 'support.faq.filter.q', a: 'support.faq.filter.a' },
  { id: 'reveal', q: 'support.faq.reveal.q', a: 'support.faq.reveal.a' },
  { id: 'safety', q: 'support.faq.safety.q', a: 'support.faq.safety.a' },
  { id: 'account', q: 'support.faq.account.q', a: 'support.faq.account.a' },
  { id: 'break', q: 'support.faq.break.q', a: 'support.faq.break.a' },
] as const;

function FaqItem({ q, a }: { q: string; a: string }) {
  const [open, setOpen] = useState(false);
  return (
    <View className="border-b-2 border-line">
      <Pressable
        onPress={() => setOpen((o) => !o)}
        accessibilityRole="button"
        accessibilityLabel={q}
        accessibilityState={{ expanded: open }}
        className="min-h-touch flex-row items-center px-4 py-3"
      >
        <Text variant="bodyBold" className="flex-1 pr-2">{q}</Text>
        <Icon name={open ? 'close' : 'plus'} size={18} />
      </Pressable>
      {open ? <Text variant="body" tone="secondary" className="px-4 pb-4">{a}</Text> : null}
    </View>
  );
}

export default function HelpScreen() {
  const router = useRouter();
  const [unread, setUnread] = useState(0);
  useEffect(() => { getSupportUnreadCount().then(setUnread); }, []);

  return (
    <Screen scroll>
      <ScreenHeader title={t('support.helpTitle')} size="large" onBack={() => router.back()} />
      <Section title={t('support.faq.title')}>
        <Card>
          {FAQ.map((f) => <FaqItem key={f.id} q={t(f.q)} a={t(f.a)} />)}
        </Card>
      </Section>
      <Section title={t('support.contact.title')}>
        <Card>
          <ListRow icon="chat" tile="pink" title={t('support.contact.cta')} onPress={() => router.push('/(app)/my-support?new=1')} />
          <ListRow icon="flag" tile="butter" title={t('support.contact.bugCta')} onPress={() => router.push('/(app)/my-support?new=1&category=bug')} />
          <ListRow
            icon="info"
            tile="mint"
            title={unread > 0 ? t('support.contact.myRequestsUnread', { count: unread }) : t('support.contact.myRequests')}
            onPress={() => router.push('/(app)/my-support')}
          />
          <ListRow icon="phone" tile="butter" title={t('settings.support.crisis')} subtitle={t('settings.support.crisisSub')} onPress={() => Linking.openURL('tel:988')} last />
        </Card>
      </Section>
    </Screen>
  );
}
