/**
 * Admin – Report Detail Screen
 * Shows report metadata, recent messages in the pair, and status controls.
 */
import React, { useEffect, useState } from 'react';
import { View, ScrollView, ActivityIndicator } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { ModerationActions } from '@/components/admin/ModerationActions';
import { AdminHeader } from '@/components/admin/AdminUi';
import { ActionButton, LoadingState, Panel, Pill, PillTone } from '@/components/ui';
import { formatDateTime } from '@/lib/format';
import { Icon, Text, useToast } from '@/components/ui';
import { useTheme } from '@/lib/theme/ThemeContext';
import { t } from '@/lib/i18n';
import type { ReportEvidence } from '@/lib/moderation';

type ReportStatus = 'open' | 'reviewed' | 'resolved' | 'dismissed';

interface AdminMessage {
  id: string;
  sender_id: string;
  /** Pseudonymous label when shown from the evidence snapshot. */
  who?: 'reporter' | 'reported';
  content: string;
  created_at: string;
}

const STATUS_ACTIONS: { label: () => string; value: ReportStatus; tone: 'neutral' | 'success' }[] = [
  { label: () => t('admin.report.markReviewed'), value: 'reviewed', tone: 'neutral' },
  { label: () => t('admin.report.markResolved'), value: 'resolved', tone: 'success' },
  { label: () => t('admin.report.dismiss'), value: 'dismissed', tone: 'neutral' },
];

const STATUS_TONE: Record<ReportStatus, PillTone> = {
  open: 'open', reviewed: 'accent', resolved: 'success', dismissed: 'neutral',
};
const STATUS_LABEL = (s: ReportStatus) => t(`admin.status.${s}`);

export default function ReportDetailScreen() {
  const router = useRouter();
  const toast = useToast();
  const { colors } = useTheme();
  const { id, pairId, reason, status: initialStatus, reporterEmail } =
    useLocalSearchParams<{
      id: string;
      pairId: string;
      reason: string;
      status: string;
      reporterEmail: string;
    }>();

  const [messages, setMessages] = useState<AdminMessage[]>([]);
  const [loadingMsgs, setLoadingMsgs] = useState(true);
  const [currentStatus, setCurrentStatus] = useState<ReportStatus>(
    (initialStatus as ReportStatus) ?? 'open',
  );
  const [updating, setUpdating] = useState(false);

  const [evidence, setEvidence] = useState<ReportEvidence | null>(null);

  // Prefer the evidence snapshot (survives account deletion); fall back to live messages.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data: ev } = await supabase.rpc('admin_get_report_evidence', { p_report_id: id });
      const row = (Array.isArray(ev) ? ev[0] : ev) as ReportEvidence | undefined;
      if (cancelled) return;
      if (row) setEvidence(row);
      if (row && row.snapshot && row.snapshot.length > 0) {
        setMessages(
          [...row.snapshot]
            .reverse()
            .map((m) => ({ id: m.id, sender_id: '', who: m.who, content: m.content, created_at: m.created_at })),
        );
      } else if (pairId) {
        const { data, error } = await supabase.rpc('admin_get_report_messages', {
          p_pair_id: pairId, p_limit: 50,
        });
        if (!cancelled && !error && data) setMessages(data as AdminMessage[]);
      }
      if (!cancelled) setLoadingMsgs(false);
    })();
    return () => { cancelled = true; };
  }, [id, pairId]);

  const reportedMessageId = evidence?.message_id ?? null;

  async function updateStatus(newStatus: ReportStatus) {
    setUpdating(true);
    const { error } = await supabase.rpc('admin_update_report_status', {
      p_report_id: id,
      p_status: newStatus,
    });
    setUpdating(false);

    if (error) {
      toast({ message: error.message, tone: 'danger' });
    } else {
      setCurrentStatus(newStatus);
    }
  }

  const field = (label: string, value: string | undefined, mono?: boolean) => (
    <View className="mb-3" accessible accessibilityLabel={`${label}: ${value ?? ''}`}>
      <Text variant="caption" tone="secondary" className="uppercase tracking-wider mb-0.5">{label}</Text>
      <Text variant="body" className={mono ? 'font-mono text-footnote' : ''} selectable>{value}</Text>
    </View>
  );

  return (
    <SafeAreaView className="flex-1 bg-bg">
      <View className="flex-1 w-full self-center px-4" style={{ maxWidth: 720 }}>
        <AdminHeader title={t('admin.report.title')} onBack={() => router.back()} />

        <ScrollView className="flex-1" contentContainerStyle={{ paddingVertical: 16 }} showsVerticalScrollIndicator={false}>
          <Panel>
            <View className="flex-row items-center justify-between mb-3" accessibilityLiveRegion="polite">
              <Pill label={STATUS_LABEL(currentStatus)} tone={STATUS_TONE[currentStatus]} />
              {updating ? (
                <View accessibilityLabel={t('admin.report.updating')}>
                  <ActivityIndicator size="small" color={colors.accent} />
                </View>
              ) : null}
            </View>
            {field(t('admin.report.reason'), reason)}
            {field(t('admin.report.reporter'), reporterEmail)}
            {field(t('admin.report.pairId'), pairId, true)}
          </Panel>

          {currentStatus === 'open' || currentStatus === 'reviewed' ? (
            <View className="mb-4">
              <Text variant="overline" tone="secondary" className="mb-2">{t('admin.report.updateStatus')}</Text>
              <View className="flex-row flex-wrap gap-2">
                {STATUS_ACTIONS.filter((a) => a.value !== currentStatus).map((a) => (
                  <ActionButton
                    key={a.value}
                    label={a.label()}
                    tone={a.tone}
                    disabled={updating}
                    onPress={() => updateStatus(a.value)}
                  />
                ))}
              </View>
            </View>
          ) : null}

          <ModerationActions
            userId={evidence?.reported_user_id ?? null}
            pairId={evidence?.pair_id ?? (pairId || null)}
            onDone={() => router.back()}
          />

          <Text variant="overline" tone="secondary" className="mb-3">
            {t('admin.report.messages')}{evidence?.captured_at ? t('admin.report.fromSnapshot') : ''}
          </Text>

          {loadingMsgs ? (
            <View className="py-8"><LoadingState label={t('admin.common.loading')} /></View>
          ) : messages.length === 0 ? (
            <Text variant="body" tone="secondary">{t('admin.report.noMessages')}</Text>
          ) : (
            <View className="gap-y-2">
              {messages.map((msg) => {
                const highlighted = msg.id === reportedMessageId;
                const who = msg.who
                  ? (msg.who === 'reporter' ? t('admin.report.reporterWho') : t('admin.report.reportedWho'))
                  : `${msg.sender_id.slice(0, 8)}…`;
                return (
                  <View
                    key={msg.id}
                    accessible
                    accessibilityLabel={t('admin.report.messageA11y', {
                      reported: highlighted ? `${t('admin.report.reported')}. ` : '',
                      who, date: formatDateTime(msg.created_at), content: msg.content,
                    })}
                    className={`rounded-xl p-3 border-2 ${highlighted ? 'bg-danger-soft border-danger' : 'bg-surface border-border'}`}
                  >
                    {highlighted ? (
                      <View className="flex-row items-center mb-1">
                        <Icon name="flag" size={14} color="danger" />
                        <Text variant="caption" tone="danger" className="uppercase ml-1">{t('admin.report.reported')}</Text>
                      </View>
                    ) : null}
                    <Text variant="caption" tone="secondary" className="mb-1 font-mono">
                      {who} · {formatDateTime(msg.created_at)}
                    </Text>
                    <Text variant="body" selectable>{msg.content}</Text>
                  </View>
                );
              })}
            </View>
          )}
          <View className="h-8" />
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}
