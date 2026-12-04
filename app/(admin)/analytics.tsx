/**
 * Admin Analytics – trends, retention, funnel, time-to-match, report rate.
 * Data: admin-only RPCs from migration 013. Charts are plain Views (no deps).
 *
 * Chart colour: single-series charts use the one accent token (identity comes
 * from the card title, so no legend box); magnitude is encoded by length, with
 * peak/total in text and an accessible summary per chart.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { View, ScrollView } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { captureError } from '@/lib/monitoring';
import { toCsv, exportCsv } from '@/lib/csvExport';
import { Banner, Text, useToast } from '@/components/ui';
import { AdminHeader } from '@/components/admin/AdminUi';
import { ChoiceRow, LinkButton, LoadingState, Panel } from '@/components/ui';
import { useTheme } from '@/lib/theme/ThemeContext';
import { t } from '@/lib/i18n';

interface DailyRow { day: string; signups: number; matches: number; active_pairs: number; messages: number; reports: number }
interface RetentionRow { cohort_week: string; cohort_size: number; retained_7: number; retained_30: number; pct_7: number | null; pct_30: number | null }
interface FunnelRow { stage: string; ord: number; users: number }
interface SummaryRow { median_match_seconds: number | null; p90_match_seconds: number | null; match_sample: number; reports: number; active_pairs: number; report_rate_pct: number | null }

const RANGES = [7, 30, 90] as const;

function isoDay(d: Date) { return d.toISOString().slice(0, 10); }

function formatDuration(sec: number | null | undefined) {
  if (sec == null) return '—';
  const n = Number(sec);
  if (n < 60) return `${Math.round(n)}s`;
  if (n < 3600) return `${Math.round(n / 60)}m`;
  if (n < 86400) return `${(n / 3600).toFixed(1)}h`;
  return `${(n / 86400).toFixed(1)}d`;
}

function ExportButton({ onPress, name }: { onPress: () => void; name: string }) {
  return (
    <LinkButton
      label={t('admin.common.exportCsv')}
      accessibilityLabel={t('admin.common.exportA11y', { name })}
      icon="send"
      onPress={onPress}
    />
  );
}

function Card({ title, onExport, children }: { title: string; onExport?: () => void; children: React.ReactNode }) {
  return (
    <Panel title={title} right={onExport ? <ExportButton onPress={onExport} name={title} /> : undefined}>
      {children}
    </Panel>
  );
}

/** Vertical bar chart built from Views: thin marks, rounded data-ends, baseline, 2 gridlines. */
function BarChart({ title, data, labels }: { title: string; data: number[]; labels: string[] }) {
  const { colors } = useTheme();
  const max = Math.max(1, ...data);
  const H = 96;
  const total = data.reduce((a, b) => a + b, 0);
  const summary = t('admin.analytics.chartSummary', { title, total, peak: max === 1 && total === 0 ? 0 : max, from: labels[0], to: labels[labels.length - 1] });
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={summary}>
      <View style={{ height: H }}>
        {[0, 0.5].map((f) => (
          <View key={f} style={{ position: 'absolute', left: 0, right: 0, top: f * H, height: 1, backgroundColor: colors.border }} />
        ))}
        <View style={{ height: H, flexDirection: 'row', alignItems: 'flex-end' }}>
          {data.map((v, i) => (
            <View key={i} style={{ flex: 1, paddingHorizontal: data.length > 40 ? 0.5 : 1.5, justifyContent: 'flex-end', height: H }}>
              <View
                style={{
                  height: Math.max(v > 0 ? 3 : 0, (v / max) * (H - 2)),
                  backgroundColor: colors.accent,
                  borderTopLeftRadius: 3, borderTopRightRadius: 3,
                }}
              />
            </View>
          ))}
        </View>
      </View>
      <View style={{ height: 2, backgroundColor: colors['field-border'] }} />
      <View className="flex-row justify-between mt-1">
        <Text variant="caption" tone="secondary">{labels[0]}</Text>
        <Text variant="caption" tone="secondary">{t('admin.analytics.peakTotal', { peak: max === 1 && total === 0 ? 0 : max, total })}</Text>
        <Text variant="caption" tone="secondary">{labels[labels.length - 1]}</Text>
      </View>
    </View>
  );
}

function Series({ title, rows, field, onExport }: {
  title: string; rows: DailyRow[]; field: keyof Omit<DailyRow, 'day'>; onExport?: () => void;
}) {
  return (
    <Card title={title} onExport={onExport}>
      {rows.length === 0 ? (
        <Text variant="footnote" tone="secondary" className="font-body">{t('admin.common.noData')}</Text>
      ) : (
        <BarChart title={title} data={rows.map((r) => Number(r[field]))} labels={rows.map((r) => r.day.slice(5))} />
      )}
    </Card>
  );
}

function Pct({ v }: { v: number | null }) {
  return <Text variant="footnote" className="w-14 text-right">{v == null ? '—' : `${v}%`}</Text>;
}

export default function AdminAnalytics() {
  const router = useRouter();
  const toast = useToast();
  const [days, setDays] = useState<number>(30);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [daily, setDaily] = useState<DailyRow[]>([]);
  const [retention, setRetention] = useState<RetentionRow[]>([]);
  const [funnel, setFunnel] = useState<FunnelRow[]>([]);
  const [summary, setSummary] = useState<SummaryRow | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const to = new Date();
    const from = new Date(Date.now() - (days - 1) * 86400000);
    const args = { p_from: isoDay(from), p_to: isoDay(to) };
    // Retention needs older cohorts to be meaningful: always look back 12 weeks+
    const retFrom = new Date(Date.now() - Math.max(days, 84) * 86400000);
    const [d, r, f, s] = await Promise.all([
      supabase.rpc('admin_analytics_daily', args),
      supabase.rpc('admin_analytics_retention', { p_from: isoDay(retFrom), p_to: isoDay(to) }),
      supabase.rpc('admin_analytics_funnel', args),
      supabase.rpc('admin_analytics_summary', args),
    ]);
    const err = d.error ?? r.error ?? f.error ?? s.error;
    if (err) {
      captureError(err, 'admin.analytics.load');
      setError(err.message);
    }
    setDaily((d.data as DailyRow[]) ?? []);
    setRetention((r.data as RetentionRow[]) ?? []);
    setFunnel((f.data as FunnelRow[]) ?? []);
    setSummary(((s.data as SummaryRow[]) ?? [])[0] ?? null);
    setLoading(false);
  }, [days]);

  useEffect(() => { load(); }, [load]);

  async function doExport(name: string, rows: object[]) {
    try {
      await exportCsv(`pennpal-${name}-${isoDay(new Date())}.csv`, toCsv(rows as Record<string, string | number | null>[]));
    } catch (e) {
      captureError(e, 'admin.analytics.export');
      toast({ message: t('admin.analytics.exportFailedBody'), tone: 'danger' });
    }
  }

  const top = funnel.find((f) => f.ord === 1)?.users ?? 0;

  return (
    <SafeAreaView className="flex-1 bg-bg">
      <View className="flex-1 w-full self-center" style={{ maxWidth: 720 }}>
        <View className="px-4">
          <AdminHeader
            title={t('admin.analytics.title')}
            onBack={() => router.back()}
            right={<LinkButton label={t('admin.common.refresh')} tone="secondary" icon="refresh" onPress={load} />}
          />
        </View>

        <View className="px-4 pt-3 pb-1">
          <ChoiceRow
            label={t('admin.analytics.range')}
            value={String(days)}
            onChange={(k) => setDays(Number(k))}
            items={RANGES.map((n) => ({ key: String(n), label: t('admin.analytics.lastDays', { n }) }))}
          />
        </View>

        {error ? (
          <View className="mx-4 mt-2">
            <Banner tone="danger" message={error} actionLabel={t('admin.common.retry')} onAction={load} />
          </View>
        ) : null}

        {loading ? (
          <LoadingState label={t('admin.common.loading')} />
        ) : (
          <ScrollView contentContainerStyle={{ padding: 16 }} showsVerticalScrollIndicator={false}>
            <View className="flex-row gap-x-2 mb-3">
              <View
                accessible
                accessibilityLabel={`${t('admin.analytics.medianMatch')}: ${formatDuration(summary?.median_match_seconds)}`}
                className="flex-1 rounded-2xl p-3 bg-accent-soft border-2 border-accent"
              >
                <Text variant="display" tone="accent">{formatDuration(summary?.median_match_seconds)}</Text>
                <Text variant="caption" tone="secondary">
                  {summary ? t('admin.analytics.medianMatchN', { n: summary.match_sample }) : t('admin.analytics.medianMatch')}
                </Text>
              </View>
              <View
                accessible
                accessibilityLabel={`${t('admin.analytics.reportRate')}: ${summary?.report_rate_pct == null ? '—' : `${summary.report_rate_pct}%`}`}
                className="flex-1 rounded-2xl p-3 bg-surface border-2 border-border"
              >
                <Text variant="display">{summary?.report_rate_pct == null ? '—' : `${summary.report_rate_pct}%`}</Text>
                <Text variant="caption" tone="secondary">
                  {t('admin.analytics.reportRateDetail', { reports: summary?.reports ?? 0, pairs: summary?.active_pairs ?? 0 })}
                </Text>
              </View>
            </View>

            <Series title={t('admin.analytics.dailySignups')} rows={daily} field="signups" onExport={() => doExport('daily', daily)} />
            <Series title={t('admin.analytics.matches')} rows={daily} field="matches" />
            <Series title={t('admin.analytics.activePairs')} rows={daily} field="active_pairs" />
            <Series title={t('admin.analytics.messages')} rows={daily} field="messages" />
            <Series title={t('admin.analytics.reports')} rows={daily} field="reports" />

            <Card title={t('admin.analytics.funnel')} onExport={() => doExport('funnel', funnel)}>
              {funnel.length === 0 ? <Text variant="footnote" tone="secondary" className="font-body">{t('admin.common.noData')}</Text> : null}
              {funnel.map((f) => {
                const pct = top > 0 ? (f.users / top) * 100 : 0;
                return (
                  <View
                    key={f.stage}
                    accessible
                    accessibilityLabel={t('admin.analytics.funnelRow', { stage: f.stage, users: f.users, pct: Math.round(pct) })}
                    className="mb-2"
                  >
                    <View className="flex-row justify-between mb-1">
                      <Text variant="footnote">{f.stage}</Text>
                      <Text variant="footnote" tone="secondary">{f.users} · {Math.round(pct)}%</Text>
                    </View>
                    <View className="h-2 rounded-full bg-surface-2 overflow-hidden">
                      <View className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
                    </View>
                  </View>
                );
              })}
            </Card>

            <Card title={t('admin.analytics.retention')} onExport={() => doExport('retention', retention)}>
              <View className="flex-row mb-1 border-b border-border pb-1">
                <Text variant="caption" tone="secondary" className="flex-1">{t('admin.analytics.weekOf')}</Text>
                <Text variant="caption" tone="secondary" className="w-12 text-right">{t('admin.analytics.users')}</Text>
                <Text variant="caption" tone="secondary" className="w-14 text-right">{t('admin.analytics.day7')}</Text>
                <Text variant="caption" tone="secondary" className="w-14 text-right">{t('admin.analytics.day30')}</Text>
              </View>
              {retention.length === 0 ? <Text variant="footnote" tone="secondary" className="font-body">{t('admin.analytics.noCohorts')}</Text> : null}
              {retention.map((r) => (
                <View
                  key={r.cohort_week}
                  accessible
                  accessibilityLabel={`${r.cohort_week}: ${r.cohort_size} ${t('admin.analytics.users')}, ${t('admin.analytics.day7')} ${r.pct_7 ?? '—'}, ${t('admin.analytics.day30')} ${r.pct_30 ?? '—'}`}
                  className="flex-row py-1.5 border-b border-border"
                >
                  <Text variant="footnote" className="flex-1">{r.cohort_week}</Text>
                  <Text variant="footnote" tone="secondary" className="w-12 text-right">{r.cohort_size}</Text>
                  <Pct v={r.pct_7} />
                  <Pct v={r.pct_30} />
                </View>
              ))}
              <Text variant="caption" tone="secondary" className="mt-2 font-body">{t('admin.analytics.retentionNote')}</Text>
            </Card>

            {summary ? (
              <Card title={t('admin.analytics.summary')} onExport={() => doExport('summary', [summary])}>
                <Text variant="footnote" tone="secondary" className="font-body">
                  {t('admin.analytics.p90', { value: formatDuration(summary.p90_match_seconds) })}
                </Text>
              </Card>
            ) : null}
            <View className="h-8" />
          </ScrollView>
        )}
      </View>
    </SafeAreaView>
  );
}
