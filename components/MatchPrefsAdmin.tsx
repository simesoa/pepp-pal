import React, { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { supabase } from '@/lib/supabase';
import { ActionButton, Input, Panel, Text, useToast } from '@/components/ui';
import { t } from '@/lib/i18n';

interface Row { grad_year: number; waiting: number; waitlisted: number }

/** Admin: max wait before soft matching preferences are ignored + waitlist counts (no user ids). */
export function MatchPrefsAdmin() {
  const toast = useToast();
  const [hours, setHours] = useState('24');
  const [rows, setRows] = useState<Row[]>([]);

  const load = useCallback(async () => {
    const [s, w] = await Promise.all([supabase.rpc('admin_get_matching_settings'), supabase.rpc('admin_get_waitlist_summary')]);
    const h = (s.data as { soft_pref_max_wait_hours?: number } | null)?.soft_pref_max_wait_hours;
    if (h !== undefined) setHours(String(h));
    setRows((w.data as Row[]) ?? []);
  }, []);
  useEffect(() => { load(); }, [load]);

  async function save() {
    const n = Math.min(336, Math.max(0, parseInt(hours, 10) || 0));
    const { error } = await supabase.rpc('admin_set_soft_pref_max_wait', { p_hours: n });
    toast(error ? { tone: 'danger', message: t('matchPrefs.admin.failed') } : { tone: 'success', message: t('matchPrefs.admin.saved') });
    load();
  }

  return (
    <Panel title={t('matchPrefs.admin.title')}>
      <Text variant="footnote" tone="secondary" className="mb-3">{t('matchPrefs.admin.body')}</Text>
      <Input label={t('matchPrefs.admin.hours')} value={hours} onChangeText={setHours} keyboardType="number-pad" className="mb-3" />
      <View className="flex-row"><ActionButton label={t('matchPrefs.admin.save')} onPress={save} /></View>
      {rows.length > 0 ? (
        <View className="mt-4">
          <Text variant="overline" tone="secondary" className="mb-1">{t('matchPrefs.admin.waitlist')}</Text>
          {rows.map((r) => (
            <Text key={r.grad_year} variant="footnote">{t('matchPrefs.admin.row', { year: r.grad_year, waiting: r.waiting, waitlisted: r.waitlisted })}</Text>
          ))}
        </View>
      ) : null}
    </Panel>
  );
}
