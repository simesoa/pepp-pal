/**
 * Admin – moderator alerts + data retention (migration 015).
 * Webhook URL is a secret: it is write-only here (the server only returns its host).
 */
import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { AdminHeader } from '@/components/admin/AdminUi';
import { ActionButton, Banner, Input, LoadingState, Panel, Text, useToast } from '@/components/ui';
import { formatDate } from '@/lib/format';
import { t, type TranslationKey } from '@/lib/i18n';

interface AlertConfig {
  enabled: boolean; url_set: boolean; url_host: string | null;
  min_interval_minutes: number; last_sent_at: string | null;
  pending_reports: number; pending_flags: number;
}
interface Retention {
  analytics_days: number; evidence_days: number; flags_days: number;
  last_run_at: string | null; last_run_result: Record<string, number> | null;
}
interface Overdue { hours: number; reports_overdue: number; flags_overdue: number }

export default function AdminAlertsScreen() {
  const router = useRouter();
  const toast = useToast();
  const [cfg, setCfg] = useState<AlertConfig | null>(null);
  const [ret, setRet] = useState<Retention | null>(null);
  const [overdue, setOverdue] = useState<Overdue | null>(null);
  const [url, setUrl] = useState('');
  const [interval, setIntervalText] = useState('15');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [a, r, o] = await Promise.all([
      supabase.rpc('admin_get_alert_config'),
      supabase.rpc('admin_get_retention_settings'),
      supabase.rpc('admin_get_unreviewed_summary', { p_hours: 24 }),
    ]);
    const err = a.error ?? r.error ?? o.error;
    if (err) { setError(err.message); return; }
    setError(null);
    setCfg(a.data as AlertConfig);
    setRet(r.data as Retention);
    setOverdue(o.data as Overdue);
    setIntervalText(String((a.data as AlertConfig).min_interval_minutes));
  }, []);

  useEffect(() => { load(); }, [load]);

  async function run(fn: () => PromiseLike<{ error: { message: string } | null }>, okKey: TranslationKey) {
    setBusy(true);
    const { error: e } = await fn();
    setBusy(false);
    if (e) { toast({ message: e.message, tone: 'danger' }); return; }
    toast({ message: t(okKey), tone: 'success' });
    setUrl('');
    load();
  }

  const save = (patch: { p_webhook_url?: string; p_enabled?: boolean; p_clear_url?: boolean }) =>
    run(
      () => supabase.rpc('admin_set_alert_config', {
        p_min_interval_minutes: Math.min(1440, Math.max(1, parseInt(interval, 10) || 15)),
        ...patch,
      }),
      'admin.alerts.saved',
    );

  return (
    <SafeAreaView className="flex-1 bg-bg">
      <View className="flex-1 w-full self-center" style={{ maxWidth: 720 }}>
        <View className="px-4">
          <AdminHeader title={t('admin.alerts.title')} onBack={() => router.back()} />
        </View>
        {error ? (
          <View className="mx-4 mt-2"><Banner tone="danger" message={error} actionLabel={t('admin.common.retry')} onAction={load} /></View>
        ) : null}
        {!cfg || !ret ? (
          error ? null : <LoadingState label={t('admin.common.loading')} />
        ) : (
          <ScrollView contentContainerStyle={{ padding: 16 }}>
            <Panel title={t('admin.alerts.overdueTitle')}>
              <Text variant="body">
                {t('admin.alerts.overdueBody', { reports: overdue?.reports_overdue ?? 0, flags: overdue?.flags_overdue ?? 0, hours: overdue?.hours ?? 24 })}
              </Text>
            </Panel>

            <Panel title={t('admin.alerts.webhookTitle')}>
              <Text variant="footnote" tone="secondary" className="mb-3">{t('admin.alerts.webhookHelp')}</Text>
              <Text variant="footnote" className="mb-2">
                {cfg.url_set ? t('admin.alerts.urlSet', { host: cfg.url_host ?? '' }) : t('admin.alerts.urlNotSet')}
                {' · '}{cfg.enabled ? t('admin.alerts.on') : t('admin.alerts.off')}
              </Text>
              <Input
                label={t('admin.alerts.urlLabel')}
                placeholder="https://hooks.slack.com/services/…"
                value={url}
                onChangeText={setUrl}
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                secureTextEntry
                className="mb-3"
              />
              <Input
                label={t('admin.alerts.intervalLabel')}
                value={interval}
                onChangeText={setIntervalText}
                keyboardType="number-pad"
                className="mb-3"
              />
              <View className="flex-row flex-wrap gap-2">
                <ActionButton label={t('admin.alerts.save')} disabled={busy}
                  onPress={() => save(url.trim() ? { p_webhook_url: url.trim() } : {})} />
                <ActionButton label={cfg.enabled ? t('admin.alerts.disable') : t('admin.alerts.enable')} disabled={busy || !cfg.url_set}
                  onPress={() => save({ p_enabled: !cfg.enabled })} />
                <ActionButton label={t('admin.alerts.sendNow')} disabled={busy || !cfg.enabled}
                  onPress={() => run(() => supabase.rpc('admin_flush_alerts'), 'admin.alerts.flushed')} />
                <ActionButton label={t('admin.alerts.clear')} tone="danger" disabled={busy || !cfg.url_set}
                  onPress={() => save({ p_clear_url: true, p_enabled: false })} />
              </View>
            </Panel>

            <Panel title={t('admin.alerts.retentionTitle')}>
              <Text variant="footnote" tone="secondary" className="mb-2">
                {t('admin.alerts.retentionBody', { analytics: ret.analytics_days, evidence: ret.evidence_days, flags: ret.flags_days })}
              </Text>
              <Text variant="footnote" className="mb-3">
                {ret.last_run_at ? t('admin.alerts.lastRun', { when: formatDate(ret.last_run_at) }) : t('admin.alerts.neverRun')}
              </Text>
              <ActionButton label={t('admin.alerts.runPurge')} disabled={busy}
                onPress={() => run(() => supabase.rpc('admin_run_retention_purge'), 'admin.alerts.purged')} />
            </Panel>
          </ScrollView>
        )}
      </View>
    </SafeAreaView>
  );
}
