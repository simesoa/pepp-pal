/**
 * Admin Analytics – trends, retention, funnel, time-to-match, report rate.
 * Data: admin-only RPCs from migration 013. Charts are plain Views (no deps).
 */
import React, { useCallback, useEffect, useState } from 'react';
import {
  View, Text, TouchableOpacity, ScrollView, SafeAreaView, ActivityIndicator, Alert,
} from 'react-native';
import { useRouter } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { captureError } from '@/lib/monitoring';
import { toCsv, exportCsv } from '@/lib/csvExport';

interface DailyRow { day: string; signups: number; matches: number; active_pairs: number; messages: number; reports: number }
interface RetentionRow { cohort_week: string; cohort_size: number; retained_7: number; retained_30: number; pct_7: number | null; pct_30: number | null }
interface FunnelRow { stage: string; ord: number; users: number }
interface SummaryRow { median_match_seconds: number | null; p90_match_seconds: number | null; match_sample: number; reports: number; active_pairs: number; report_rate_pct: number | null }

const RANGES = [7, 30, 90] as const;
const ACCENT = '#7c6af7';

function isoDay(d: Date) { return d.toISOString().slice(0, 10); }

function formatDuration(sec: number | null | undefined) {
  if (sec == null) return '—';
  const n = Number(sec);
  if (n < 60) return `${Math.round(n)}s`;
  if (n < 3600) return `${Math.round(n / 60)}m`;
  if (n < 86400) return `${(n / 3600).toFixed(1)}h`;
  return `${(n / 86400).toFixed(1)}d`;
}

function ExportButton({ onPress }: { onPress: () => void }) {
  return (
    <TouchableOpacity onPress={onPress} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
      <Text className="text-penn-accent text-xs font-semibold">Export CSV</Text>
    </TouchableOpacity>
  );
}

function Card({ title, onExport, children }: { title: string; onExport?: () => void; children: React.ReactNode }) {
  return (
    <View className="bg-penn-surface rounded-2xl p-4 mb-3">
      <View className="flex-row items-center justify-between mb-3">
        <Text className="text-penn-muted text-xs uppercase tracking-wider">{title}</Text>
        {onExport && <ExportButton onPress={onExport} />}
      </View>
      {children}
    </View>
  );
}

/** Vertical bar chart built from Views. */
function BarChart({ data, labels }: { data: number[]; labels: string[] }) {
  const max = Math.max(1, ...data);
  const H = 90;
  const total = data.reduce((a, b) => a + b, 0);
  return (
    <View>
      <View style={{ height: H, flexDirection: 'row', alignItems: 'flex-end' }}>
        {data.map((v, i) => (
          <View key={i} style={{ flex: 1, paddingHorizontal: data.length > 40 ? 0 : 1, justifyContent: 'flex-end', height: H }}>
            <View style={{ height: Math.max(v > 0 ? 2 : 0, (v / max) * H), backgroundColor: ACCENT, borderRadius: 2 }} />
          </View>
        ))}
      </View>
      <View className="flex-row justify-between mt-1">
        <Text className="text-penn-muted text-[10px]">{labels[0]}</Text>
        <Text className="text-penn-muted text-[10px]">peak {max} · total {total}</Text>
        <Text className="text-penn-muted text-[10px]">{labels[labels.length - 1]}</Text>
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
        <Text className="text-penn-muted text-[13px]">No data</Text>
      ) : (
        <BarChart data={rows.map((r) => Number(r[field]))} labels={rows.map((r) => r.day.slice(5))} />
      )}
    </Card>
  );
}

function Pct({ v }: { v: number | null }) {
  return <Text className="text-penn-text text-[13px] w-14 text-right">{v == null ? '—' : `${v}%`}</Text>;
}

export default function AdminAnalytics() {
  const router = useRouter();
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
      Alert.alert('Export failed', 'Could not export CSV.');
    }
  }

  const top = funnel.find((f) => f.ord === 1)?.users ?? 0;

  return (
    <SafeAreaView className="flex-1 bg-penn-bg">
      <View className="flex-row items-center justify-between px-5 py-3 border-b border-penn-border">
        <TouchableOpacity onPress={() => router.back()} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <Text className="text-penn-accent text-base">← Back</Text>
        </TouchableOpacity>
        <Text className="text-penn-text font-bold text-base">Analytics</Text>
        <TouchableOpacity onPress={load} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
          <Text className="text-penn-muted text-sm">Refresh</Text>
        </TouchableOpacity>
      </View>

      <View className="flex-row px-4 pt-3 pb-2 gap-x-2">
        {RANGES.map((n) => (
          <TouchableOpacity
            key={n}
            onPress={() => setDays(n)}
            className={`flex-1 rounded-xl py-2 items-center border ${days === n ? 'bg-penn-accent border-penn-accent' : 'bg-penn-surface border-penn-border'}`}
          >
            <Text className={`text-xs font-semibold ${days === n ? 'text-white' : 'text-penn-muted'}`}>Last {n} days</Text>
          </TouchableOpacity>
        ))}
      </View>

      {error && (
        <View className="mx-4 mt-1 bg-red-900/40 border border-red-800 rounded-xl px-4 py-2.5">
          <Text className="text-red-300 text-[13px]">{error}</Text>
        </View>
      )}

      {loading ? (
        <View className="flex-1 items-center justify-center"><ActivityIndicator color={ACCENT} /></View>
      ) : (
        <ScrollView contentContainerStyle={{ padding: 20 }} showsVerticalScrollIndicator={false}>
          <View className="flex-row gap-x-3 mb-3">
            <View className="flex-1 rounded-2xl p-4 bg-penn-accent/20 border border-penn-accent/30">
              <Text className="text-penn-accent text-2xl font-bold mb-1">{formatDuration(summary?.median_match_seconds)}</Text>
              <Text className="text-penn-muted text-xs">Median time-to-match{summary ? ` (n=${summary.match_sample})` : ''}</Text>
            </View>
            <View className="flex-1 rounded-2xl p-4 bg-penn-surface">
              <Text className="text-penn-text text-2xl font-bold mb-1">
                {summary?.report_rate_pct == null ? '—' : `${summary.report_rate_pct}%`}
              </Text>
              <Text className="text-penn-muted text-xs">
                Report rate ({summary?.reports ?? 0} reports / {summary?.active_pairs ?? 0} active pairs)
              </Text>
            </View>
          </View>

          <Series title="Daily signups" rows={daily} field="signups" onExport={() => doExport('daily', daily)} />
          <Series title="Matches created" rows={daily} field="matches" />
          <Series title="Active pairs (≥1 message)" rows={daily} field="active_pairs" />
          <Series title="Messages per day" rows={daily} field="messages" />
          <Series title="Reports per day" rows={daily} field="reports" />

          <Card title="Funnel (signups in range)" onExport={() => doExport('funnel', funnel)}>
            {funnel.map((f) => {
              const pct = top > 0 ? (f.users / top) * 100 : 0;
              return (
                <View key={f.stage} className="mb-2">
                  <View className="flex-row justify-between mb-1">
                    <Text className="text-penn-text text-[13px]">{f.stage}</Text>
                    <Text className="text-penn-muted text-[13px]">{f.users} · {Math.round(pct)}%</Text>
                  </View>
                  <View className="h-2 rounded-full bg-penn-border overflow-hidden">
                    <View style={{ width: `${pct}%`, backgroundColor: ACCENT, height: '100%' }} />
                  </View>
                </View>
              );
            })}
          </Card>

          <Card title="Retention by signup week" onExport={() => doExport('retention', retention)}>
            <View className="flex-row mb-2">
              <Text className="text-penn-muted text-[11px] flex-1">Week of</Text>
              <Text className="text-penn-muted text-[11px] w-10 text-right">Users</Text>
              <Text className="text-penn-muted text-[11px] w-14 text-right">7-day</Text>
              <Text className="text-penn-muted text-[11px] w-14 text-right">30-day</Text>
            </View>
            {retention.length === 0 && <Text className="text-penn-muted text-[13px]">No cohorts</Text>}
            {retention.map((r) => (
              <View key={r.cohort_week} className="flex-row py-1.5 border-b border-penn-border">
                <Text className="text-penn-text text-[13px] flex-1">{r.cohort_week}</Text>
                <Text className="text-penn-muted text-[13px] w-10 text-right">{r.cohort_size}</Text>
                <Pct v={r.pct_7} />
                <Pct v={r.pct_30} />
              </View>
            ))}
            <Text className="text-penn-muted text-[11px] mt-2">
              Retained = sent a message 7–14 (or 30–37) days after signup. “—” = window not elapsed yet.
            </Text>
          </Card>

          {summary && (
            <Card title="Summary" onExport={() => doExport('summary', [summary])}>
              <Text className="text-penn-muted text-[13px]">
                p90 time-to-match: {formatDuration(summary.p90_match_seconds)}
              </Text>
            </Card>
          )}
          <View className="h-8" />
        </ScrollView>
      )}
    </SafeAreaView>
  );
}
