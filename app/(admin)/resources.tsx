/**
 * Admin – campus resources editor, CSV import and care-alert queue (migration 023).
 * Care alerts show the conversation reference only: no reporter, no subject, no school.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { AdminHeader } from '@/components/admin/AdminUi';
import {
  ActionButton, Banner, Button, Chip, EmptyState, Input, LoadingState, Panel, Pill, Tabs, Text, useConfirm, useToast,
} from '@/components/ui';
import { formatDate } from '@/lib/format';
import { RESOURCE_KINDS, type ResourceKind } from '@/lib/resources';
import { t, type TranslationKey } from '@/lib/i18n';

type Tab = 'resources' | 'care' | 'import';
interface AdminResource {
  id: string; school_domain: string | null; kind: ResourceKind; name: string; phone: string | null;
  text_number: string | null; text_keyword: string | null; url: string | null; hours: string | null;
  notes: string | null; sort_order: number; active: boolean;
}
type CareStatus = 'open' | 'in_progress' | 'resolved' | 'dismissed';
interface CareAlert { id: string; pair_id: string; concern: string; status: CareStatus; admin_note: string | null; created_at: string; resolved_at: string | null }

const EMPTY = { id: null as string | null, school_domain: '', kind: 'counseling' as ResourceKind, name: '', phone: '', text_number: '', text_keyword: '', url: '', hours: '', notes: '', active: true };
type Form = typeof EMPTY;

export default function AdminResourcesScreen() {
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const [tab, setTab] = useState<Tab>('resources');
  const [rows, setRows] = useState<AdminResource[] | null>(null);
  const [alerts, setAlerts] = useState<CareAlert[] | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [csv, setCsv] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [r, a] = await Promise.all([supabase.rpc('admin_list_resources'), supabase.rpc('admin_list_care_alerts')]);
    if (r.error) setError(r.error.message); else setRows((r.data as AdminResource[]) ?? []);
    if (a.error) setError(a.error.message); else setAlerts((a.data as CareAlert[]) ?? []);
  }, []);
  useEffect(() => { load(); }, [load]);

  const fail = (m: string) => setError(t('resources.admin.error', { message: m }));

  async function save() {
    if (!form) return;
    setBusy(true); setError(null);
    const { error: e } = await supabase.rpc('admin_upsert_resource', {
      p_id: form.id, p_school_domain: form.school_domain, p_kind: form.kind, p_name: form.name,
      p_phone: form.phone, p_text_number: form.text_number, p_text_keyword: form.text_keyword,
      p_url: form.url, p_hours: form.hours, p_notes: form.notes, p_sort_order: 100, p_active: form.active,
    });
    setBusy(false);
    if (e) return fail(e.message);
    setForm(null); toast({ tone: 'success', message: t('resources.admin.saved') }); load();
  }

  async function remove(r: AdminResource) {
    const ok = await confirm({ title: t('resources.admin.delete'), message: t('resources.admin.deleteConfirm', { name: r.name }), confirmLabel: t('resources.admin.delete'), destructive: true });
    if (!ok) return;
    const { error: e } = await supabase.rpc('admin_delete_resource', { p_id: r.id });
    if (e) return fail(e.message);
    toast({ tone: 'success', message: t('resources.admin.deleted') }); load();
  }

  async function runImport() {
    setBusy(true); setError(null);
    const { data, error: e } = await supabase.rpc('admin_import_resources_csv', { p_csv: csv });
    setBusy(false);
    if (e) return fail(e.message);
    setCsv(''); toast({ tone: 'success', message: t('resources.admin.import.done', { count: String(data) }) }); load();
  }

  async function setStatus(a: CareAlert, status: CareStatus) {
    const { error: e } = await supabase.rpc('admin_set_care_alert_status', { p_id: a.id, p_status: status, p_note: null });
    if (e) return fail(e.message);
    toast({ tone: 'success', message: t('resources.admin.care.updated') }); load();
  }

  const set = (k: keyof Form) => (v: string) => setForm((f) => (f ? { ...f, [k]: v } : f));
  const tabs = [
    { key: 'resources' as Tab, label: t('resources.admin.tabs.resources') },
    { key: 'care' as Tab, label: t('resources.admin.tabs.care'), badge: (alerts ?? []).filter((a) => a.status === 'open').length },
    { key: 'import' as Tab, label: t('resources.admin.tabs.import') },
  ];

  return (
    <SafeAreaView className="flex-1 bg-bg">
      <View className="flex-1 w-full self-center" style={{ maxWidth: 720 }}>
        <View className="px-4">
          <AdminHeader title={t('resources.admin.title')} onBack={() => router.back()} />
          <View className="my-3"><Tabs items={tabs} value={tab} onChange={setTab} /></View>
        </View>
        <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 48 }} keyboardShouldPersistTaps="handled">
          {error ? <View className="mb-3"><Banner tone="danger" message={error} onDismiss={() => setError(null)} /></View> : null}

          {tab === 'resources' ? (
            rows === null ? <LoadingState label={t('admin.common.loading')} /> : form ? (
              <Panel title={t(form.id ? 'resources.admin.edit' : 'resources.admin.add')}>
                <Input label={t('resources.admin.form.domain')} hint={t('resources.admin.form.domainHint')} value={form.school_domain} onChangeText={set('school_domain')} autoCapitalize="none" autoCorrect={false} className="mb-3" />
                <View accessibilityRole="radiogroup" accessibilityLabel={t('resources.admin.form.kind')} className="flex-row flex-wrap mb-3" style={{ gap: 8 }}>
                  {RESOURCE_KINDS.map((k) => <Chip key={k} label={t(`resources.kind.${k}`)} selected={form.kind === k} onPress={() => setForm({ ...form, kind: k })} />)}
                </View>
                <Input label={t('resources.admin.form.name')} value={form.name} onChangeText={set('name')} maxLength={120} className="mb-3" />
                <Input label={t('resources.admin.form.phone')} hint={t('resources.admin.form.contactHint')} value={form.phone} onChangeText={set('phone')} keyboardType="phone-pad" className="mb-3" />
                <Input label={t('resources.admin.form.textNumber')} value={form.text_number} onChangeText={set('text_number')} keyboardType="number-pad" className="mb-3" />
                <Input label={t('resources.admin.form.textKeyword')} value={form.text_keyword} onChangeText={set('text_keyword')} autoCapitalize="characters" className="mb-3" />
                <Input label={t('resources.admin.form.url')} value={form.url} onChangeText={set('url')} autoCapitalize="none" autoCorrect={false} keyboardType="url" className="mb-3" />
                <Input label={t('resources.admin.form.hours')} value={form.hours} onChangeText={set('hours')} maxLength={200} className="mb-3" />
                <Input label={t('resources.admin.form.notes')} value={form.notes} onChangeText={set('notes')} multiline maxLength={500} className="mb-3" />
                <View className="flex-row mb-4">
                  <Chip label={t('resources.admin.form.active')} selected={form.active} onPress={() => setForm({ ...form, active: !form.active })} />
                </View>
                <View style={{ gap: 8 }}>
                  <Button label={t('resources.admin.save')} onPress={save} loading={busy} disabled={!form.name.trim()} />
                  <Button label={t('resources.admin.cancel')} variant="ghost" onPress={() => setForm(null)} />
                </View>
              </Panel>
            ) : (
              <>
                <View className="mb-3"><Button label={t('resources.admin.add')} onPress={() => setForm({ ...EMPTY })} /></View>
                {rows.length === 0 ? <EmptyState compact title={t('resources.admin.empty')} /> : rows.map((r) => (
                  <Panel key={r.id} title={r.school_domain ? t('resources.admin.scopeSchool', { domain: r.school_domain }) : t('resources.admin.scopeGlobal')}
                    right={<View className="flex-row" style={{ gap: 6 }}>{!r.active ? <Pill label={t('resources.admin.inactive')} /> : null}<Pill label={t(`resources.kind.${r.kind}`)} tone="accent" /></View>}>
                    <Text variant="bodyBold">{r.name}</Text>
                    <Text variant="footnote" tone="secondary" className="mb-3">{[r.phone, r.text_number && `${r.text_keyword ?? ''} → ${r.text_number}`, r.url].filter(Boolean).join(' · ')}</Text>
                    <View className="flex-row" style={{ gap: 8 }}>
                      <ActionButton label={t('resources.admin.edit')} accessibilityLabel={`${t('resources.admin.edit')} ${r.name}`} onPress={() => setForm({ id: r.id, school_domain: r.school_domain ?? '', kind: r.kind, name: r.name, phone: r.phone ?? '', text_number: r.text_number ?? '', text_keyword: r.text_keyword ?? '', url: r.url ?? '', hours: r.hours ?? '', notes: r.notes ?? '', active: r.active })} />
                      <ActionButton tone="danger" label={t('resources.admin.delete')} accessibilityLabel={`${t('resources.admin.delete')} ${r.name}`} onPress={() => remove(r)} />
                    </View>
                  </Panel>
                ))}
              </>
            )
          ) : null}

          {tab === 'import' ? (
            <Panel>
              <Text variant="footnote" tone="secondary" className="mb-3">{t('resources.admin.import.intro')}</Text>
              <Input label={t('resources.admin.import.label')} value={csv} onChangeText={setCsv} multiline numberOfLines={8} autoCapitalize="none" autoCorrect={false} className="mb-3" />
              <Button label={t('resources.admin.import.run')} onPress={runImport} loading={busy} disabled={!csv.trim()} />
            </Panel>
          ) : null}

          {tab === 'care' ? (
            alerts === null ? <LoadingState label={t('admin.common.loading')} /> : (
              <>
                <Text variant="footnote" tone="secondary" className="mb-3">{t('resources.admin.care.intro')}</Text>
                {alerts.length === 0 ? <EmptyState compact title={t('resources.admin.care.empty')} /> : alerts.map((a) => (
                  <Panel key={a.id} title={t('resources.admin.care.pair', { id: a.pair_id.slice(0, 8) })}
                    right={<Pill label={t(`resources.admin.care.status.${a.status}` as TranslationKey)} tone={a.status === 'open' ? 'open' : a.status === 'in_progress' ? 'accent' : 'neutral'} />}>
                    <Text variant="bodyBold" className="mb-1">{t(`resources.worried.concern.${a.concern as 'other'}`)}</Text>
                    <Text variant="caption" tone="secondary" className="mb-3">{formatDate(a.created_at)}</Text>
                    <View className="flex-row flex-wrap" style={{ gap: 8 }}>
                      {a.status === 'open' ? <ActionButton label={t('resources.admin.care.start')} onPress={() => setStatus(a, 'in_progress')} /> : null}
                      {a.status === 'open' || a.status === 'in_progress' ? <ActionButton tone="success" label={t('resources.admin.care.resolve')} onPress={() => setStatus(a, 'resolved')} /> : null}
                      {a.status === 'open' || a.status === 'in_progress' ? <ActionButton label={t('resources.admin.care.dismiss')} onPress={() => setStatus(a, 'dismissed')} /> : null}
                      {a.status === 'resolved' || a.status === 'dismissed' ? <ActionButton label={t('resources.admin.care.reopen')} onPress={() => setStatus(a, 'open')} /> : null}
                    </View>
                  </Panel>
                ))}
              </>
            )
          ) : null}
        </ScrollView>
      </View>
    </SafeAreaView>
  );
}
