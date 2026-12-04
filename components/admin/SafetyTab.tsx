/** Admin "Safety" tab: content-safety flags (self-harm, threats, sexual, bullying, grooming, spam) awaiting review, with category/severity filters + counts. */
import React, { useCallback, useEffect, useState } from 'react';
import { View, FlatList, ScrollView } from 'react-native';
import { supabase } from '@/lib/supabase';
import type { SafetyFlag } from '@/lib/moderation';
import { Text, useToast } from '@/components/ui';
import { t, TranslationKey } from '@/lib/i18n';
import { ActionButton, ChoiceRow, EmptyState, LinkButton, LoadingState, Panel, Pill } from '@/components/ui';
import { formatDateTime } from '@/lib/format';

const CATEGORIES = ['self_harm', 'threat', 'sexual_solicitation', 'sexual_harassment', 'bullying_hate', 'grooming', 'spam_drugs'] as const;
type CategoryFilter = 'all' | (typeof CATEGORIES)[number];
type SeverityFilter = 'any' | 'high' | 'medium';
interface FlagCount { category: string; severity: string; n: number }
const isHigh = (sev?: string) => sev === 'acute' || sev === 'severe';
const sevTone = (sev?: string) => (isHigh(sev) ? 'danger' : sev === 'concern' || sev === 'moderate' ? 'open' : 'neutral') as 'danger' | 'open' | 'neutral';
const catLabel = (c: string) => t(`contentSafety.admin.category.${c}` as TranslationKey);
const sevLabel = (s: string) => t(`contentSafety.admin.severity.${s}` as TranslationKey);

export function SafetyTab({ onCount }: { onCount?: (openCount: number) => void }) {
  const toast = useToast();
  const [flags, setFlags] = useState<SafetyFlag[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAll, setShowAll] = useState(false);
  const [category, setCategory] = useState<CategoryFilter>('all');
  const [severity, setSeverity] = useState<SeverityFilter>('any');
  const [counts, setCounts] = useState<FlagCount[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    const status = showAll ? null : 'open';
    const [flagsRes, countsRes] = await Promise.all([
      supabase.rpc('admin_get_safety_flags', { p_status: status, p_category: category === 'all' ? null : category, p_severity: null }),
      supabase.rpc('admin_get_safety_flag_counts', { p_status: status }),
    ]);
    if (flagsRes.error) toast({ message: flagsRes.error.message, tone: 'danger' });
    else setFlags((flagsRes.data ?? []) as SafetyFlag[]);
    if (!countsRes.error) {
      const c = ((countsRes.data ?? []) as FlagCount[]).map((r) => ({ ...r, n: Number(r.n) }));
      setCounts(c);
      if (!showAll) onCount?.(c.reduce((a, r) => a + r.n, 0));
    }
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showAll, category, onCount]);

  useEffect(() => { load(); }, [load]);

  async function setStatus(id: string, status: SafetyFlag['status']) {
    const { error } = await supabase.rpc('admin_update_safety_flag', { p_flag_id: id, p_status: status });
    if (error) toast({ message: error.message, tone: 'danger' });
    else load();
  }

  const statusLabel = (s: string) => (s === 'open' ? t('admin.status.open') : s === 'handled' ? t('admin.status.handled') : t('admin.status.dismissed'));

  const byCategory = (c: string) => counts.filter((r) => r.category === c).reduce((a, r) => a + r.n, 0);
  const total = counts.reduce((a, r) => a + r.n, 0);
  const visible = flags.filter((f) =>
    severity === 'any' ? true : severity === 'high' ? isHigh(f.severity) : !isHigh(f.severity));

  return (
    <View className="flex-1">
      <View className="px-4 pb-1">
        <ChoiceRow
          label={t('admin.safety.filterA11y')}
          value={showAll ? 'all' : 'open'}
          onChange={(k) => setShowAll(k === 'all')}
          items={[{ key: 'open', label: t('admin.dashboard.filter.open') }, { key: 'all', label: t('admin.dashboard.filter.all') }]}
        />
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} className="px-4 flex-grow-0" contentContainerStyle={{ paddingRight: 16 }}>
        <ChoiceRow
          label={t('contentSafety.admin.filterCategoryA11y')}
          value={category}
          onChange={setCategory}
          items={[
            { key: 'all' as CategoryFilter, label: `${t('contentSafety.admin.all')} (${total})` },
            ...CATEGORIES.map((c) => ({ key: c as CategoryFilter, label: `${catLabel(c)} (${byCategory(c)})` })),
          ]}
        />
      </ScrollView>
      <View className="px-4 pb-1">
        <ChoiceRow
          label={t('contentSafety.admin.filterSeverityA11y')}
          value={severity}
          onChange={setSeverity}
          items={[
            { key: 'any', label: t('contentSafety.admin.severityFilter.any') },
            { key: 'high', label: `${sevLabel('acute')} / ${sevLabel('severe')}` },
            { key: 'medium', label: `${sevLabel('concern')} / ${sevLabel('moderate')}` },
          ]}
        />
      </View>
      {loading ? (
        <LoadingState label={t('admin.common.loading')} />
      ) : (
        <FlatList
          data={visible}
          keyExtractor={(f) => f.id}
          contentContainerStyle={{ padding: 16, paddingTop: 8 }}
          ListEmptyComponent={<EmptyState compact title={t('admin.safety.empty')} body={t('admin.safety.emptyBody')} />}
          renderItem={({ item }) => (
            <Panel>
              <View className="flex-row items-center justify-between mb-2">
                <View className="flex-row flex-wrap items-center" style={{ gap: 6 }}>
                  <Pill label={statusLabel(item.status)} tone={item.status === 'open' ? 'open' : 'neutral'} />
                  <Pill label={catLabel(item.category ?? 'self_harm')} tone="accent" />
                  <Pill label={sevLabel(item.severity ?? 'concern')} tone={sevTone(item.severity)} />
                  {item.source === 'provider' ? <Pill label={t('contentSafety.admin.source.provider')} tone="neutral" /> : null}
                </View>
                <Text variant="caption" tone="secondary">{formatDateTime(item.created_at)}</Text>
              </View>
              <Text variant="body" className="mb-2">{item.excerpt}</Text>
              <Text variant="caption" tone="secondary" className="font-mono mb-3">
                {t('admin.safety.pair', { id: item.pair_id ? `${item.pair_id.slice(0, 8)}…` : t('admin.safety.pairDeleted') })}
              </Text>
              {item.status === 'open' ? (
                <View className="flex-row gap-x-2">
                  <ActionButton grow tone="success" label={t('admin.safety.markHandled')} onPress={() => setStatus(item.id, 'handled')} />
                  <ActionButton grow label={t('admin.safety.dismiss')} onPress={() => setStatus(item.id, 'dismissed')} />
                </View>
              ) : (
                <LinkButton label={t('admin.safety.reopen')} onPress={() => setStatus(item.id, 'open')} />
              )}
            </Panel>
          )}
        />
      )}
    </View>
  );
}
