/**
 * Admin research dashboard. Aggregates only, k-anonymised server-side (migration 021) and
 * re-checked here (enforceMinCell). Exports: aggregate CSV and a de-identified dataset
 * (consented respondents, respondent code only, free text excluded).
 */
import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { captureError } from '@/lib/monitoring';
import { exportCsv, toCsv } from '@/lib/csvExport';
import { AdminHeader } from '@/components/admin/AdminUi';
import { ActionButton, Banner, ChoiceRow, LoadingState, Panel, StatTile, Text, useToast } from '@/components/ui';
import { AGGREGATE_COLUMNS, AggregateRow, DATASET_COLUMNS, RESEARCH_MIN_CELL, enforceMinCell, pickColumns } from '@/lib/surveys';
import { t } from '@/lib/i18n';

interface Overview {
  k: number;
  consented_respondents: number | null;
  surveys: { id: string; key: string; version: number; title: string; active: boolean; responses: number | null }[];
}
type Group = 'none' | 'grad_year' | 'school';
const K = RESEARCH_MIN_CELL;

export default function ResearchAdmin() {
  const router = useRouter();
  const toast = useToast();
  const [ov, setOv] = useState<Overview | null>(null);
  const [err, setErr] = useState(false);
  const [surveyKey, setSurveyKey] = useState<string | null>(null);
  const [group, setGroup] = useState<Group>('none');
  const [rows, setRows] = useState<AggregateRow[]>([]);

  const load = useCallback(async () => {
    const { data, error } = await supabase.rpc('admin_research_overview');
    if (error) { captureError(error, 'admin.research.load'); setErr(true); return; }
    setErr(false);
    const o = data as Overview;
    setOv(o);
    setSurveyKey((cur) => cur ?? o.surveys[0]?.key ?? null);
  }, []);
  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (!surveyKey) return;
    supabase.rpc('admin_research_aggregate', { p_survey_key: surveyKey, p_group_by: group }).then(({ data, error }) => {
      if (error) { captureError(error, 'admin.research.aggregate'); setRows([]); return; }
      setRows(enforceMinCell((data ?? []) as AggregateRow[]));
    });
  }, [surveyKey, group]);

  const setActive = async (id: string, active: boolean) => {
    const { error } = await supabase.rpc('admin_set_survey_active', { p_survey_id: id, p_active: active });
    if (error) captureError(error, 'admin.research.activate'); else load();
  };

  const exportAggregate = async () => {
    await exportCsv(`research-aggregate-${surveyKey}.csv`, toCsv(pickColumns(rows as unknown as Record<string, unknown>[], AGGREGATE_COLUMNS), [...AGGREGATE_COLUMNS]));
  };
  const exportDataset = async () => {
    const { data, error } = await supabase.rpc('admin_research_export_dataset', { p_survey_key: surveyKey, p_include_free_text: false });
    if (error) { captureError(error, 'admin.research.export'); toast(t('research.admin.exportError')); return; }
    const list = (data ?? []) as Record<string, unknown>[];
    if (list.length === 0) { toast(t('research.admin.exportEmpty', { k: K })); return; }
    await exportCsv(`research-dataset-${surveyKey}.csv`, toCsv(pickColumns(list, DATASET_COLUMNS), [...DATASET_COLUMNS]));
    toast(t('research.admin.exported', { count: list.length }));
  };

  const questions = Array.from(new Set(rows.map((r) => r.question_id)));
  const hidden = t('research.admin.suppressed', { k: K });

  return (
    <SafeAreaView className="flex-1 bg-bg">
      <View className="flex-1 w-full self-center px-4" style={{ maxWidth: 720 }}>
        <AdminHeader title={t('research.admin.title')} onBack={() => router.back()} />
        {err ? <View className="mt-3"><Banner tone="danger" message={t('research.admin.loadError')} /></View> : !ov ? <LoadingState label={t('common.loading')} /> : (
          <ScrollView contentContainerStyle={{ paddingVertical: 16 }}>
            <Text variant="footnote" tone="secondary" className="mb-3">{t('research.admin.intro', { k: K })}</Text>
            <StatTile label={t('research.admin.respondents')} value={ov.consented_respondents == null ? hidden : String(ov.consented_respondents)} />
            <Panel title={t('research.admin.surveys')}>
              {ov.surveys.map((s) => (
                <View key={s.id} className="flex-row items-center justify-between min-h-touch">
                  <View className="flex-1 pr-2">
                    <Text variant="bodyBold">{s.title} · {t('research.admin.version', { version: s.version })}</Text>
                    <Text variant="caption" tone="secondary">{t('research.admin.responses')}: {s.responses == null ? hidden : s.responses} · {s.active ? t('research.admin.active') : t('research.admin.inactive')}</Text>
                  </View>
                  <ActionButton
                    label={s.active ? t('research.admin.deactivate') : t('research.admin.activate')}
                    accessibilityLabel={t(s.active ? 'research.admin.deactivateA11y' : 'research.admin.activateA11y', { title: s.title })}
                    onPress={() => setActive(s.id, !s.active)}
                  />
                </View>
              ))}
            </Panel>
            {ov.surveys.length > 0 ? (
              <Panel title={t('research.admin.results')}>
                <View className="mb-3">
                  <ChoiceRow
                    label={t('research.admin.pickSurvey')}
                    value={surveyKey ?? ''}
                    onChange={setSurveyKey}
                    items={Array.from(new Set(ov.surveys.map((s) => s.key))).map((k) => ({ key: k, label: k }))}
                  />
                </View>
                <View className="mb-3">
                  <ChoiceRow<Group>
                    label={t('research.admin.groupBy')}
                    value={group}
                    onChange={setGroup}
                    items={[
                      { key: 'none', label: t('research.admin.groupNone') },
                      { key: 'grad_year', label: t('research.admin.groupYear') },
                      { key: 'school', label: t('research.admin.groupSchool') },
                    ]}
                  />
                </View>
                {rows.length === 0 ? <Text variant="footnote" tone="secondary">{t('research.admin.noResults', { k: K })}</Text> : questions.map((qid) => (
                  <View key={qid} className="mb-3">
                    <Text variant="bodyBold">{qid}</Text>
                    {Array.from(new Set(rows.filter((r) => r.question_id === qid).map((r) => r.group))).map((g) => {
                      const rs = rows.filter((r) => r.question_id === qid && r.group === g);
                      return (
                        <View key={g} accessible accessibilityLabel={`${g}: ${rs.map((r) => `${r.option} ${r.count ?? hidden}`).join(', ')}`}>
                          <Text variant="caption" tone="secondary">{g} · {t('research.admin.n', { n: rs[0].n_respondents })}{rs[0].mean != null ? ` · ${t('research.admin.mean', { mean: rs[0].mean })}` : ''}</Text>
                          <Text variant="footnote">{rs.map((r) => `${r.option}: ${r.count ?? hidden}`).join('   ')}</Text>
                        </View>
                      );
                    })}
                  </View>
                ))}
                <View style={{ gap: 8 }} className="mt-2">
                  <ActionButton label={t('research.admin.exportAggregate')} onPress={exportAggregate} />
                  <ActionButton label={t('research.admin.exportDataset')} onPress={exportDataset} />
                  <Text variant="caption" tone="secondary">{t('research.admin.exportDatasetNote', { k: K })}</Text>
                </View>
              </Panel>
            ) : null}
            <Banner tone="info" message={t('research.admin.irb')} />
          </ScrollView>
        )}
      </View>
    </SafeAreaView>
  );
}
