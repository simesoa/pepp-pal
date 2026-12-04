/** Admin – support queue (migration 020): status workflow, canned replies, in-app replies. */
import React, { useCallback, useEffect, useState } from 'react';
import { Pressable, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { AdminHeader } from '@/components/admin/AdminUi';
import { MatchPrefsAdmin } from '@/components/MatchPrefsAdmin';
import { STATUS_LABEL, STATUS_TONE } from '@/components/SupportThread';
import { CATEGORY_LABEL } from '@/components/SupportContactForm';
import {
  ActionButton, Banner, EmptyState, Input, LoadingState, Panel, Pill, Tabs, Text, useToast,
} from '@/components/ui';
import { formatDate } from '@/lib/format';
import type { SupportCategory, SupportMessage, SupportStatus } from '@/lib/support';
import { t } from '@/lib/i18n';

interface QueueItem {
  id: string; category: SupportCategory; status: SupportStatus; created_at: string; updated_at: string;
  app_version: string | null; platform: string | null; message_count: number; awaiting_reply: boolean;
  preview: string | null; reply_email: string | null;
}
interface AdminThread {
  id: string; category: SupportCategory; status: SupportStatus; created_at: string;
  app_version: string | null; platform: string | null; reply_email: string | null; messages: SupportMessage[];
}
interface Canned { id: string; title: string; body: string; active: boolean }
const STATUSES: SupportStatus[] = ['open', 'in_progress', 'resolved', 'closed'];

export default function AdminSupportScreen() {
  const router = useRouter();
  const toast = useToast();
  const [filter, setFilter] = useState<'open' | 'all'>('open');
  const [items, setItems] = useState<QueueItem[] | null>(null);
  const [canned, setCanned] = useState<Canned[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [thread, setThread] = useState<AdminThread | null>(null);
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);

  const loadQueue = useCallback(async () => {
    const [q, c] = await Promise.all([
      supabase.rpc('admin_list_support_requests', { p_status: null, p_limit: 100 }),
      supabase.rpc('admin_list_canned_replies'),
    ]);
    if (q.error) { setError(q.error.message); return; }
    setError(null);
    setItems(q.data as QueueItem[]);
    setCanned(((c.data as Canned[]) ?? []).filter((x) => x.active));
  }, []);
  useEffect(() => { loadQueue(); }, [loadQueue]);

  async function open(id: string) {
    const { data, error: e } = await supabase.rpc('admin_get_support_thread', { p_request_id: id });
    if (e) { toast({ tone: 'danger', message: t('support.admin.loadFailed') }); return; }
    setThread(data as AdminThread);
    setReply('');
  }

  async function send(status: SupportStatus) {
    if (!thread || !reply.trim()) return;
    setBusy(true);
    const { error: e } = await supabase.rpc('admin_reply_support_request', { p_request_id: thread.id, p_body: reply.trim(), p_status: status });
    setBusy(false);
    if (e) { toast({ tone: 'danger', message: e.message }); return; }
    toast({ tone: 'success', message: t('support.admin.sent') });
    await open(thread.id);
    loadQueue();
  }

  async function setStatus(status: SupportStatus) {
    if (!thread) return;
    const { error: e } = await supabase.rpc('admin_set_support_status', { p_request_id: thread.id, p_status: status });
    if (e) { toast({ tone: 'danger', message: e.message }); return; }
    toast({ tone: 'success', message: t('support.admin.statusSaved') });
    await open(thread.id);
    loadQueue();
  }

  const visible = (items ?? []).filter((i) => filter === 'all' || i.status === 'open' || i.status === 'in_progress');

  return (
    <SafeAreaView className="flex-1 bg-bg">
      <View className="flex-1 w-full self-center" style={{ maxWidth: 720 }}>
        <View className="px-4">
          <AdminHeader title={t('support.admin.title')} onBack={() => (thread ? setThread(null) : router.back())} />
        </View>
        {error ? <View className="mx-4 mt-2"><Banner tone="danger" message={error} actionLabel={t('common.retry')} onAction={loadQueue} /></View> : null}
        <ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
          {thread ? (
            <>
              <Panel title={t(CATEGORY_LABEL[thread.category])} right={<Pill label={t(STATUS_LABEL[thread.status])} tone={STATUS_TONE[thread.status]} />}>
                {thread.platform ? <Text variant="caption" tone="secondary">{t('support.admin.device', { version: thread.app_version ?? '?', platform: thread.platform })}</Text> : null}
                {thread.reply_email ? <Text variant="caption" tone="secondary">{t('support.admin.replyEmail', { email: thread.reply_email })}</Text> : null}
                {thread.messages.map((m) => (
                  <View key={m.id} className={`mt-3 rounded-2xl border-2 p-3 ${m.sender === 'admin' ? 'bg-accent-soft border-line' : 'bg-surface border-border'}`}>
                    <Text variant="caption" tone="secondary">{m.sender === 'admin' ? t('support.thread.team') : t('support.thread.you')} · {formatDate(m.created_at)}</Text>
                    <Text variant="body">{m.body}</Text>
                  </View>
                ))}
              </Panel>
              <Panel title={t('support.admin.canned')}>
                <View className="flex-row flex-wrap gap-2">
                  {canned.map((c) => <ActionButton key={c.id} label={c.title} tone="neutral" onPress={() => setReply(c.body)} />)}
                </View>
              </Panel>
              <Panel title={t('support.admin.reply')}>
                <Input label={t('support.admin.replyHint')} value={reply} onChangeText={setReply} multiline numberOfLines={4} textAlignVertical="top" className="mb-3" />
                <View className="flex-row flex-wrap gap-2">
                  <ActionButton label={t('support.admin.send')} disabled={busy || !reply.trim()} onPress={() => send('in_progress')} />
                  <ActionButton label={`${t('support.admin.send')} + ${t(STATUS_LABEL.resolved)}`} tone="success" disabled={busy || !reply.trim()} onPress={() => send('resolved')} />
                </View>
              </Panel>
              <Panel title={t('support.admin.setStatus')}>
                <View className="flex-row flex-wrap gap-2">
                  {STATUSES.map((s) => <ActionButton key={s} label={t(STATUS_LABEL[s])} tone="neutral" disabled={s === thread.status} onPress={() => setStatus(s)} />)}
                </View>
              </Panel>
            </>
          ) : (
            <>
              <Tabs items={[{ key: 'open', label: t('support.admin.filterOpen') }, { key: 'all', label: t('support.admin.filterAll') }]} value={filter} onChange={setFilter} />
              <View className="mt-3">
                {!items ? (error ? null : <LoadingState label={t('common.loading')} />) : visible.length === 0 ? (
                  <EmptyState compact title={t('support.admin.empty')} />
                ) : visible.map((i) => (
                  <Pressable
                    key={i.id}
                    onPress={() => open(i.id)}
                    accessibilityRole="button"
                    accessibilityLabel={`${t(CATEGORY_LABEL[i.category])}. ${i.preview ?? ''}`}
                    className="min-h-touch"
                  >
                    <Panel title={`${t(CATEGORY_LABEL[i.category])} · ${formatDate(i.created_at)}`} right={<Pill label={t(STATUS_LABEL[i.status])} tone={STATUS_TONE[i.status]} />}>
                      <Text variant="body" numberOfLines={2}>{i.preview}</Text>
                      <Text variant="caption" tone="secondary" className="mt-1">
                        {i.awaiting_reply ? `${t('support.admin.awaiting')} · ` : ''}{t('support.admin.messages', { count: i.message_count })}
                      </Text>
                    </Panel>
                  </Pressable>
                ))}
              </View>
              <View className="mt-4"><MatchPrefsAdmin /></View>
            </>
          )}
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}
