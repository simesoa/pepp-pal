/** Admin "Safety" tab: crisis-flagged messages awaiting review. */
import React, { useCallback, useEffect, useState } from 'react';
import { View, FlatList } from 'react-native';
import { supabase } from '@/lib/supabase';
import type { SafetyFlag } from '@/lib/moderation';
import { Text, useToast } from '@/components/ui';
import { t } from '@/lib/i18n';
import { ActionButton, ChoiceRow, EmptyState, LinkButton, LoadingState, Panel, Pill } from '@/components/ui';
import { formatDateTime } from '@/lib/format';

export function SafetyTab({ onCount }: { onCount?: (openCount: number) => void }) {
  const toast = useToast();
  const [flags, setFlags] = useState<SafetyFlag[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAll, setShowAll] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase.rpc('admin_get_safety_flags', {
      p_status: showAll ? null : 'open',
    });
    if (error) toast({ message: error.message, tone: 'danger' });
    else {
      const rows = (data ?? []) as SafetyFlag[];
      setFlags(rows);
      if (!showAll) onCount?.(rows.length);
    }
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showAll, onCount]);

  useEffect(() => { load(); }, [load]);

  async function setStatus(id: string, status: SafetyFlag['status']) {
    const { error } = await supabase.rpc('admin_update_safety_flag', { p_flag_id: id, p_status: status });
    if (error) toast({ message: error.message, tone: 'danger' });
    else load();
  }

  const statusLabel = (s: string) => (s === 'open' ? t('admin.status.open') : s === 'handled' ? t('admin.status.handled') : t('admin.status.dismissed'));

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
      {loading ? (
        <LoadingState label={t('admin.common.loading')} />
      ) : (
        <FlatList
          data={flags}
          keyExtractor={(f) => f.id}
          contentContainerStyle={{ padding: 16, paddingTop: 8 }}
          ListEmptyComponent={<EmptyState compact title={t('admin.safety.empty')} body={t('admin.safety.emptyBody')} />}
          renderItem={({ item }) => (
            <Panel>
              <View className="flex-row items-center justify-between mb-2">
                <Pill label={statusLabel(item.status)} tone={item.status === 'open' ? 'open' : 'neutral'} />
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
