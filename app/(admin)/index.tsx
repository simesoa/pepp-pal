/**
 * Admin Dashboard – Stats + Reports + Users tabs
 */
import React, { useCallback, useEffect, useState } from 'react';
import { View, Pressable, FlatList, ScrollView, RefreshControl } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { SafetyTab } from '@/components/admin/SafetyTab';
import { ModerationActions } from '@/components/admin/ModerationActions';
import { AdminHeader } from '@/components/admin/AdminUi';
import {
  ActionButton, Banner, ChoiceRow, EmptyState, Icon, LinkButton, LoadingState, Panel, Pill, PillTone, StatTile, Tabs, Text,
  useConfirm, useToast,
} from '@/components/ui';
import { formatDate } from '@/lib/format';
import { useTheme } from '@/lib/theme/ThemeContext';
import { t } from '@/lib/i18n';

// ── Types ─────────────────────────────────────────────────────────────────────

type ReportStatus = 'open' | 'reviewed' | 'resolved' | 'dismissed';
type Tab = 'stats' | 'reports' | 'users' | 'safety';
type ReportFilter = 'open' | 'all';

interface AdminReport {
  id: string;
  reporter_id: string;
  pair_id: string;
  reason: string;
  status: ReportStatus;
  created_at: string;
  reporter_email: string;
  pair_user1_id: string;
  pair_user2_id: string;
}

interface AdminUser {
  id: string;
  email: string;
  grad_year: number;
  status: 'waiting' | 'matched';
  is_banned: boolean;
  is_admin: boolean;
  pair_id: string | null;
  created_at: string;
  muted_until?: string | null;
}

interface PilotStats {
  total_users: number;
  banned_users: number;
  waiting_users: number;
  matched_users: number;
  active_pairs: number;
  inactive_pairs: number;
  open_reports: number;
  total_messages: number;
  waiting_by_year: Record<string, number> | null;
  matched_by_year: Record<string, number> | null;
  event_counts: Record<string, number> | null;
}

// ── Helpers ───────────────────────────────────────────────────────────────────

const STATUS_TONE: Record<ReportStatus, PillTone> = {
  open: 'open', reviewed: 'accent', resolved: 'success', dismissed: 'neutral',
};

function obfuscateEmail(email: string) {
  const [local, domain] = email.split('@');
  return `${local.slice(0, 3)}…@${domain ?? '?'}`;
}

// ── Stats components ──────────────────────────────────────────────────────────

function YearBreakdown({ title, data }: { title: string; data: Record<string, number> | null }) {
  if (!data || Object.keys(data).length === 0) return null;
  const entries = Object.entries(data).sort(([a], [b]) => Number(a) - Number(b));
  const max = Math.max(...Object.values(data), 1);

  return (
    <Panel title={title}>
      {entries.map(([year, count]) => (
        <View
          key={year}
          accessible
          accessibilityLabel={`${t('admin.common.classOf', { year })}: ${count}`}
          className="flex-row items-center justify-between min-h-[32px]"
        >
          <Text variant="body" className="flex-1">{t('admin.common.classOf', { year })}</Text>
          <View className="h-2 rounded-full bg-surface-2 overflow-hidden mr-3" style={{ width: 80 }}>
            <View className="h-full rounded-full bg-accent" style={{ width: `${Math.min(100, (count / max) * 100)}%` }} />
          </View>
          <Text variant="footnote" tone="secondary" className="w-8 text-right">{count}</Text>
        </View>
      ))}
    </Panel>
  );
}

function EventCounts({ data }: { data: Record<string, number> | null }) {
  if (!data || Object.keys(data).length === 0) {
    return (
      <Panel title={t('admin.dashboard.stats.events')}>
        <Text variant="footnote" tone="secondary" className="font-body">{t('admin.dashboard.stats.noEvents')}</Text>
      </Panel>
    );
  }
  const entries = Object.entries(data).sort(([, a], [, b]) => b - a);
  return (
    <Panel title={t('admin.dashboard.stats.events')}>
      {entries.map(([event, count]) => (
        <View key={event} accessible accessibilityLabel={`${event}: ${count}`} className="flex-row items-center justify-between min-h-[32px]">
          <Text variant="footnote" className="font-mono flex-1">{event}</Text>
          <Text variant="footnote" tone="secondary">{count}</Text>
        </View>
      ))}
    </Panel>
  );
}

function StatsTab({ stats, loading, onRefresh, refreshing, onRetry }: {
  stats: PilotStats | null;
  loading: boolean;
  onRefresh: () => void;
  refreshing: boolean;
  onRetry: () => void;
}) {
  const { colors } = useTheme();
  if (loading) return <LoadingState label={t('admin.common.loading')} />;
  if (!stats) {
    return (
      <View className="flex-1 items-center justify-center px-8">
        <Text variant="bodyBold" className="text-center">{t('admin.dashboard.stats.loadFailedTitle')}</Text>
        <Text variant="footnote" tone="secondary" className="text-center mb-3 font-body">{t('admin.dashboard.stats.loadFailedBody')}</Text>
        <ActionButton label={t('admin.common.retry')} onPress={onRetry} />
      </View>
    );
  }

  const allTime: [string, number][] = [
    [t('admin.dashboard.stats.totalMessages'), stats.total_messages],
    [t('admin.dashboard.stats.inactivePairs'), stats.inactive_pairs],
    [t('admin.dashboard.stats.bannedUsers'), stats.banned_users],
  ];

  return (
    <ScrollView
      contentContainerStyle={{ padding: 16 }}
      showsVerticalScrollIndicator={false}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />}
    >
      <Text variant="overline" tone="secondary" accessibilityRole="header" className="mb-2">{t('admin.dashboard.stats.overview')}</Text>
      <View className="flex-row flex-wrap gap-2 mb-3">
        <StatTile label={t('admin.dashboard.stats.totalUsers')} value={stats.total_users} accent />
        <StatTile label={t('admin.dashboard.stats.activePairs')} value={stats.active_pairs} />
        <StatTile label={t('admin.dashboard.stats.waiting')} value={stats.waiting_users} />
        <StatTile label={t('admin.dashboard.stats.matched')} value={stats.matched_users} />
        <StatTile label={t('admin.dashboard.stats.openReports')} value={stats.open_reports} />
      </View>

      <Panel title={t('admin.dashboard.stats.allTime')}>
        {allTime.map(([label, value], i) => (
          <View
            key={label}
            accessible
            accessibilityLabel={`${label}: ${value}`}
            className={`flex-row justify-between items-center min-h-[36px] ${i < allTime.length - 1 ? 'border-b border-border' : ''}`}
          >
            <Text variant="body">{label}</Text>
            <Text variant="bodyBold" tone="secondary">{value}</Text>
          </View>
        ))}
      </Panel>

      <YearBreakdown title={t('admin.dashboard.stats.waitingByYear')} data={stats.waiting_by_year} />
      <YearBreakdown title={t('admin.dashboard.stats.matchedByYear')} data={stats.matched_by_year} />
      <EventCounts data={stats.event_counts} />
      <View className="h-8" />
    </ScrollView>
  );
}

// ── Report row ────────────────────────────────────────────────────────────────

function ReportRow({ item, onPress }: { item: AdminReport; onPress: () => void }) {
  const statusLabel = t(`admin.status.${item.status}`);
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={t('admin.dashboard.reports.rowA11y', { status: statusLabel, date: formatDate(item.created_at), reason: item.reason })}
      className="bg-surface border-2 border-border rounded-2xl p-3 mb-2 min-h-touch flex-row items-center"
    >
      <View className="flex-1">
        <View className="flex-row items-center justify-between mb-1">
          <Pill label={statusLabel} tone={STATUS_TONE[item.status]} />
          <Text variant="caption" tone="secondary">{formatDate(item.created_at)}</Text>
        </View>
        <Text variant="body" numberOfLines={2}>{item.reason}</Text>
        <Text variant="caption" tone="secondary">{t('admin.dashboard.reports.from', { email: obfuscateEmail(item.reporter_email) })}</Text>
      </View>
      <View className="ml-2"><Icon name="chevronRight" size={18} color="text-2" /></View>
    </Pressable>
  );
}

// ── User row ──────────────────────────────────────────────────────────────────

function UserRow({ item, onBanToggle, onChanged }: { item: AdminUser; onBanToggle: () => void; onChanged: () => void }) {
  const muted = !!item.muted_until && new Date(item.muted_until) > new Date();
  const email = obfuscateEmail(item.email);
  return (
    <View className="bg-surface border-2 border-border rounded-2xl p-3 mb-2">
      <View className="flex-row items-center justify-between mb-1">
        <View className="flex-row items-center gap-x-1.5">
          {item.is_banned ? <Pill tone="danger" label={t('admin.dashboard.users.banned')} /> : null}
          {muted ? <Pill tone="open" label={t('admin.dashboard.users.muted')} /> : null}
          {item.is_admin ? <Pill tone="accent" label={t('admin.dashboard.users.admin')} /> : null}
        </View>
        <Text variant="caption" tone="secondary">{t('admin.common.classOf', { year: item.grad_year })}</Text>
      </View>
      <Text variant="bodyBold" numberOfLines={1}>{email}</Text>
      <View className="flex-row items-center justify-between">
        <Text variant="caption" tone="secondary" className="flex-1">
          {t('admin.dashboard.users.joined', { status: t(`admin.status.${item.status}`), date: formatDate(item.created_at) })}
        </Text>
        {!item.is_admin ? (
          <ActionButton
            tone={item.is_banned ? 'success' : 'danger'}
            label={item.is_banned ? t('admin.dashboard.users.unban') : t('admin.dashboard.users.ban')}
            accessibilityLabel={t(item.is_banned ? 'admin.dashboard.users.unbanA11y' : 'admin.dashboard.users.banA11y', { email })}
            onPress={onBanToggle}
          />
        ) : null}
      </View>
      {!item.is_admin ? (
        <View className="mt-3">
          <ModerationActions userId={item.id} pairId={item.pair_id} onDone={onChanged} />
        </View>
      ) : null}
    </View>
  );
}

// ── Main screen ───────────────────────────────────────────────────────────────

export default function AdminDashboard() {
  const router = useRouter();
  const { adminRole } = useAuth();
  const isAdminRole = adminRole === 'admin';   // team + campus resources are admin-only RPCs (019/023/024)
  const confirm = useConfirm();
  const toast = useToast();
  const { colors } = useTheme();
  const [tab, setTab] = useState<Tab>('stats');
  const [reportFilter, setReportFilter] = useState<ReportFilter>('open');
  const [reports, setReports] = useState<AdminReport[]>([]);
  const [users, setUsers] = useState<AdminUser[]>([]);
  const [stats, setStats] = useState<PilotStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [safetyOpen, setSafetyOpen] = useState(0);
  const [fetchError, setFetchError] = useState<string | null>(null);
  const fetchStats = useCallback(async () => {
    const { data, error } = await supabase.rpc('admin_get_pilot_stats');
    if (error) { setFetchError(error.message); return; }
    if (data) setStats(data as PilotStats);
  }, []);

  const fetchReports = useCallback(async () => {
    const { data, error } = await supabase.rpc('admin_get_reports', {
      p_status: reportFilter === 'open' ? 'open' : null,
    });
    if (error) { setFetchError(error.message); return; }
    if (data) setReports(data as AdminReport[]);
  }, [reportFilter]);

  const fetchUsers = useCallback(async () => {
    const { data, error } = await supabase.rpc('admin_get_users', {
      p_limit: 100, p_offset: 0,
    });
    if (error) { setFetchError(error.message); return; }
    if (data) setUsers(data as AdminUser[]);
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setFetchError(null);
    await Promise.all([fetchStats(), fetchReports(), fetchUsers()]);
    setLoading(false);
  }, [fetchStats, fetchReports, fetchUsers]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (tab === 'reports') fetchReports();
  }, [reportFilter, tab, fetchReports]);

  async function onRefresh() {
    setRefreshing(true);
    setFetchError(null);
    if (tab === 'stats')   await fetchStats();
    if (tab === 'reports') await fetchReports();
    if (tab === 'users')   await fetchUsers();
    setRefreshing(false);
  }

  async function handleBanToggle(user: AdminUser) {
    const action = user.is_banned ? 'unban' : 'ban';
    const ok = await confirm({
      title: t(action === 'ban' ? 'admin.dashboard.ban.banTitle' : 'admin.dashboard.ban.unbanTitle'),
      message: t(action === 'ban' ? 'admin.dashboard.ban.banBody' : 'admin.dashboard.ban.unbanBody'),
      confirmLabel: t(action === 'ban' ? 'admin.dashboard.users.ban' : 'admin.dashboard.users.unban'),
      destructive: !user.is_banned,
    });
    if (!ok) return;
    const { error } = await supabase.rpc('admin_set_ban', {
      p_user_id: user.id,
      p_banned: !user.is_banned,
    });
    if (error) {
      toast({ message: error.message, tone: 'danger' });
    } else {
      await Promise.all([fetchUsers(), fetchStats()]);
      toast({ message: t(action === 'ban' ? 'admin.dashboard.ban.banDone' : 'admin.dashboard.ban.unbanDone'), tone: 'success' });
    }
  }

  const openCounts = reports.filter((r) => r.status === 'open').length;
  const tabItems = [
    { key: 'stats' as Tab, label: t('admin.dashboard.tabs.stats') },
    { key: 'reports' as Tab, label: t('admin.dashboard.tabs.reports'), badge: openCounts },
    { key: 'users' as Tab, label: `${t('admin.dashboard.tabs.users')} (${users.length})` },
    { key: 'safety' as Tab, label: t('admin.dashboard.tabs.safety'), badge: safetyOpen },
  ];

  const refreshControl = <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.accent} />;

  return (
    <SafeAreaView className="flex-1 bg-bg">
      <View className="flex-1 w-full self-center" style={{ maxWidth: 720 }}>
        <View className="px-4">
          <AdminHeader
            title={t('admin.dashboard.title')}
            onBack={() => router.back()}
            right={
              <>
                {isAdminRole && <LinkButton label={t('trust.team.title')} tone="secondary" icon="shield" onPress={() => router.push('/(admin)/team')} />}
                <LinkButton label={t('trust.schools.title')} tone="secondary" icon="info" onPress={() => router.push('/(admin)/schools')} />
                {isAdminRole && <LinkButton label={t('resources.admin.dashboardLink')} tone="secondary" icon="heart" onPress={() => router.push('/(admin)/campus-resources')} />}
                <LinkButton label={t('support.admin.title')} tone="secondary" icon="chat" onPress={() => router.push('/(admin)/support-queue')} />
                <LinkButton label={t('admin.dashboard.alerts')} accessibilityLabel={t('admin.dashboard.alertsA11y')} tone="secondary" icon="info" onPress={() => router.push('/(admin)/alerts')} />
                <LinkButton label={t('research.admin.link')} accessibilityLabel={t('research.admin.linkA11y')} tone="secondary" icon="info" onPress={() => router.push('/(admin)/research' as never)} />
                <LinkButton label={t('admin.dashboard.analytics')} accessibilityLabel={t('admin.dashboard.analyticsA11y')} icon="chat" onPress={() => router.push('/(admin)/analytics')} />
                <LinkButton label={t('admin.common.refresh')} accessibilityLabel={t('admin.dashboard.refreshA11y')} tone="secondary" icon="refresh" onPress={load} />
              </>
            }
          />
        </View>

        {fetchError ? (
          <View className="mx-4 mt-3">
            <Banner tone="danger" message={fetchError} actionLabel={t('admin.common.retry')} onAction={load} />
          </View>
        ) : null}

        <View className="px-4 pt-3 pb-2">
          <Tabs items={tabItems} value={tab} onChange={setTab} />
        </View>

        {tab === 'reports' ? (
          <View className="px-4 pb-1">
            <ChoiceRow
              label={t('admin.dashboard.filterA11y')}
              value={reportFilter}
              onChange={setReportFilter}
              items={[{ key: 'open', label: t('admin.dashboard.filter.open') }, { key: 'all', label: t('admin.dashboard.filter.all') }]}
            />
          </View>
        ) : null}

        {tab === 'safety' ? (
          <SafetyTab onCount={setSafetyOpen} />
        ) : tab === 'stats' ? (
          <StatsTab stats={stats} loading={loading} onRefresh={onRefresh} refreshing={refreshing} onRetry={load} />
        ) : tab === 'reports' ? (
          loading ? (
            <LoadingState label={t('admin.common.loading')} />
          ) : (
            <FlatList
              data={reports}
              keyExtractor={(item) => item.id}
              contentContainerStyle={{ padding: 16, paddingTop: 8 }}
              showsVerticalScrollIndicator={false}
              refreshControl={refreshControl}
              ListEmptyComponent={
                <EmptyState compact
                  title={reportFilter === 'open' ? t('admin.dashboard.reports.emptyOpen') : t('admin.dashboard.reports.emptyAll')}
                  body={t('admin.dashboard.reports.emptyBody')}
                />
              }
              renderItem={({ item }) => (
                <ReportRow
                  item={item}
                  onPress={() =>
                    router.push({
                      pathname: '/(admin)/report/[id]',
                      params: {
                        id: item.id,
                        pairId: item.pair_id,
                        reason: item.reason,
                        status: item.status,
                        reporterEmail: item.reporter_email,
                      },
                    })
                  }
                />
              )}
            />
          )
        ) : loading ? (
          <LoadingState label={t('admin.common.loading')} />
        ) : (
          <FlatList
            data={users}
            keyExtractor={(item) => item.id}
            contentContainerStyle={{ padding: 16, paddingTop: 8 }}
            showsVerticalScrollIndicator={false}
            refreshControl={refreshControl}
            ListEmptyComponent={<EmptyState compact title={t('admin.dashboard.users.empty')} />}
            renderItem={({ item }) => (
              <UserRow item={item} onBanToggle={() => handleBanToggle(item)} onChanged={fetchUsers} />
            )}
          />
        )}
      </View>
    </SafeAreaView>
  );
}
