import React, { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { CATEGORY_LABEL } from '@/components/SupportContactForm';
import { Banner, Button, Input, LoadingState, Pill, PillTone, Text } from '@/components/ui';
import { formatDate } from '@/lib/format';
import { getSupportThread, replySupportRequest, SUPPORT_MAX_LENGTH, SupportStatus, SupportThread as Thread } from '@/lib/support';
import { t } from '@/lib/i18n';

export const STATUS_LABEL = {
  open: 'support.status.open', in_progress: 'support.status.in_progress',
  resolved: 'support.status.resolved', closed: 'support.status.closed',
} as const;
export const STATUS_TONE: Record<SupportStatus, PillTone> = {
  open: 'open', in_progress: 'accent', resolved: 'success', closed: 'neutral',
};

/** The user's view of one support request: messages + reply box. */
export function SupportThread({ requestId }: { requestId: string }) {
  const [thread, setThread] = useState<Thread | null>(null);
  const [failed, setFailed] = useState(false);
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const th = await getSupportThread(requestId);
    setFailed(!th);
    setThread(th);
  }, [requestId]);
  useEffect(() => { load(); }, [load]);

  async function send() {
    setBusy(true);
    setError(null);
    const err = await replySupportRequest(requestId, reply);
    setBusy(false);
    if (err) return setError(t(err === 'closed' ? 'support.thread.closed' : 'support.contact.errors.generic'));
    setReply('');
    load();
  }

  if (failed) return <Banner tone="danger" message={t('support.thread.loadFailed')} actionLabel={t('common.retry')} onAction={load} />;
  if (!thread) return <LoadingState label={t('common.loading')} />;

  return (
    <View style={{ gap: 12 }}>
      <View className="flex-row items-center justify-between">
        <Text variant="bodyBold">{t(CATEGORY_LABEL[thread.category])}</Text>
        <Pill label={t(STATUS_LABEL[thread.status])} tone={STATUS_TONE[thread.status]} />
      </View>
      {thread.messages.map((m) => (
        <View
          key={m.id}
          accessible
          accessibilityLabel={`${m.sender === 'admin' ? t('support.thread.team') : t('support.thread.you')}. ${m.body}`}
          className={`rounded-2xl border-2 p-3 ${m.sender === 'admin' ? 'bg-accent-soft border-line self-start' : 'bg-surface border-border self-end'}`}
          style={{ maxWidth: '88%' }}
        >
          <Text variant="caption" tone="secondary">
            {m.sender === 'admin' ? t('support.thread.team') : t('support.thread.you')} · {formatDate(m.created_at)}
          </Text>
          <Text variant="body">{m.body}</Text>
        </View>
      ))}
      {thread.status === 'closed' ? (
        <Text variant="footnote" tone="secondary">{t('support.thread.closed')}</Text>
      ) : (
        <View style={{ gap: 10 }}>
          <Input
            label={t('support.thread.reply')}
            placeholder={t('support.thread.replyPlaceholder')}
            value={reply}
            onChangeText={(v) => setReply(v.slice(0, SUPPORT_MAX_LENGTH))}
            multiline
            numberOfLines={3}
            textAlignVertical="top"
          />
          {error ? <Banner tone="danger" message={error} /> : null}
          <Button label={t('support.thread.send')} onPress={send} loading={busy} disabled={busy || !reply.trim()} />
        </View>
      )}
    </View>
  );
}
