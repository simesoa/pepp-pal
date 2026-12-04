import React, { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Banner, Button, Card, EmptyState, ListRow, LoadingState, Screen, ScreenHeader, useToast } from '@/components/ui';
import { SupportContactForm } from '@/components/SupportContactForm';
import { SupportThread, STATUS_LABEL } from '@/components/SupportThread';
import { getMySupportRequests, SupportCategory, SUPPORT_CATEGORIES, SupportRequestSummary } from '@/lib/support';
import { CATEGORY_LABEL } from '@/components/SupportContactForm';
import { t } from '@/lib/i18n';

/** Support hub: ?id=<request> shows a thread, ?new=1 the contact form, otherwise my requests. */
export default function SupportScreen() {
  const router = useRouter();
  const toast = useToast();
  const params = useLocalSearchParams<{ id?: string; new?: string; category?: string }>();
  const [list, setList] = useState<SupportRequestSummary[] | null>(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async () => {
    const r = await getMySupportRequests();
    setFailed(r === null);
    setList(r ?? []);
  }, []);
  useEffect(() => { if (!params.id && !params.new) load(); }, [load, params.id, params.new]);

  const preset = SUPPORT_CATEGORIES.includes(params.category as SupportCategory) ? (params.category as SupportCategory) : 'question';

  if (params.id) {
    return (
      <Screen scroll keyboard>
        <ScreenHeader title={t('support.title')} onBack={() => router.replace('/(app)/my-support')} />
        <SupportThread requestId={params.id} />
      </Screen>
    );
  }
  if (params.new) {
    return (
      <Screen scroll keyboard>
        <ScreenHeader title={t('support.contact.title')} onBack={() => router.back()} />
        <SupportContactForm
          initialCategory={preset}
          onSubmitted={(id) => {
            toast({ tone: 'success', message: t('support.contact.sent') });
            router.replace({ pathname: '/(app)/my-support', params: { id } });
          }}
        />
      </Screen>
    );
  }
  return (
    <Screen scroll>
      <ScreenHeader title={t('support.contact.myRequests')} size="large" onBack={() => router.back()} />
      {failed ? <Banner tone="danger" message={t('support.contact.errors.load')} actionLabel={t('common.retry')} onAction={load} /> : null}
      {!list ? <LoadingState label={t('common.loading')} /> : list.length === 0 ? (
        <EmptyState compact title={t('support.thread.empty')} body={t('support.thread.emptyBody')} />
      ) : (
        <Card>
          {list.map((r, i) => (
            <ListRow
              key={r.id}
              title={t(CATEGORY_LABEL[r.category])}
              subtitle={r.preview ?? undefined}
              value={r.unread > 0 ? t('support.thread.unread', { count: r.unread }) : t(STATUS_LABEL[r.status])}
              onPress={() => router.push({ pathname: '/(app)/my-support', params: { id: r.id } })}
              last={i === list.length - 1}
            />
          ))}
        </Card>
      )}
      <View className="mt-4">
        <Button label={t('support.contact.new')} leftIcon="plus" onPress={() => router.push('/(app)/my-support?new=1')} />
      </View>
    </Screen>
  );
}
