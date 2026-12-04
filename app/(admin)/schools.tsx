/**
 * Admin – school launch gating (migration 019): who is launched (allowlisted),
 * waitlist demand per school, and the strict-mode switch (migration 011).
 */
import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { AdminHeader } from '@/components/admin/AdminUi';
import { ActionButton, Banner, Input, LoadingState, Panel, Pill, Text, useToast } from '@/components/ui';
import { t } from '@/lib/i18n';

interface School {
  domain: string; school_name: string | null; launched: boolean; blocked: boolean;
  users_count: number; waiting_count: number; waitlist_count: number; waitlist_contacts: number;
}

export default function AdminSchoolsScreen() {
  const router = useRouter();
  const toast = useToast();
  const [schools, setSchools] = useState<School[] | null>(null);
  const [strict, setStrict] = useState<boolean | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [domain, setDomain] = useState('');
  const [contacts, setContacts] = useState<{ domain: string; emails: string[] } | null>(null);

  const load = useCallback(async () => {
    const [s, m] = await Promise.all([supabase.rpc('admin_get_schools'), supabase.rpc('admin_get_matching_settings')]);
    const err = s.error ?? m.error;
    if (err) { setError(err.message); return; }
    setError(null);
    setSchools((s.data ?? []) as School[]);
    setStrict(!!(m.data as { strict_domain_mode?: boolean } | null)?.strict_domain_mode);
  }, []);
  useEffect(() => { load(); }, [load]);

  async function run(fn: () => PromiseLike<{ error: { message: string } | null }>, okMsg?: string) {
    setBusy(true);
    const { error: e } = await fn();
    setBusy(false);
    if (e) { toast({ message: t('trust.schools.failed'), tone: 'danger' }); return; }
    if (okMsg) toast({ message: okMsg, tone: 'success' });
    load();
  }

  async function showContacts(d: string) {
    const { data, error: e } = await supabase.rpc('admin_get_waitlist_contacts', { p_domain: d });
    if (e) { toast({ message: t('trust.schools.failed'), tone: 'danger' }); return; }
    setContacts({ domain: d, emails: ((data ?? []) as { contact_email: string }[]).map((r) => r.contact_email) });
  }

  return (
    <SafeAreaView className="flex-1 bg-bg">
      <View className="flex-1 w-full self-center" style={{ maxWidth: 720 }}>
        <View className="px-4"><AdminHeader title={t('trust.schools.title')} onBack={() => router.back()} /></View>
        {error ? <View className="mx-4 mt-2"><Banner tone="danger" message={error} actionLabel={t('admin.common.retry')} onAction={load} /></View> : null}
        {!schools ? (error ? null : <LoadingState label={t('admin.common.loading')} />) : (
          <ScrollView contentContainerStyle={{ padding: 16 }}>
            <Panel title={t('trust.schools.title')}>
              <Text variant="footnote" tone="secondary" className="mb-3">{t('trust.schools.intro')}</Text>
              <Banner tone={strict ? 'success' : 'warning'} message={strict ? t('trust.schools.strictOn') : t('trust.schools.strictOff')} />
              <View className="mt-3 self-start">
                <ActionButton label={strict ? t('trust.schools.strictDisable') : t('trust.schools.strictEnable')} disabled={busy}
                  onPress={() => run(() => supabase.rpc('admin_set_matching_settings', { p_strict_domain_mode: !strict }))} />
              </View>
              <View className="mt-4">
                <Input label={t('trust.schools.addLabel')} placeholder={t('trust.schools.addPlaceholder')} value={domain}
                  onChangeText={setDomain} autoCapitalize="none" autoCorrect={false} className="mb-3" />
                <View className="self-start">
                  <ActionButton label={t('trust.schools.add')} disabled={busy || !domain.trim()}
                    onPress={() => run(() => supabase.rpc('admin_set_school_launch', { p_domain: domain.trim(), p_launched: true }), t('trust.schools.launchedDone')).then(() => setDomain(''))} />
                </View>
              </View>
            </Panel>

            {schools.length === 0 ? <Text variant="footnote">{t('trust.schools.empty')}</Text> : null}
            {schools.map((s) => {
              const status = s.blocked ? t('trust.schools.blocked') : s.launched ? t('trust.schools.launched') : t('trust.schools.waitlist');
              const counts = t('trust.schools.counts', { users: s.users_count, waiting: s.waiting_count, wait: s.waitlist_count, contacts: s.waitlist_contacts });
              return (
                <Panel key={s.domain} title={s.school_name ? `${s.school_name} (${s.domain})` : s.domain}>
                  <View accessible accessibilityLabel={t('trust.schools.rowA11y', { domain: s.domain, status, counts })}>
                    <View className="flex-row mb-2"><Pill label={status} tone={s.blocked ? 'danger' : s.launched ? 'success' : 'open'} /></View>
                    <Text variant="footnote" tone="secondary">{counts}</Text>
                  </View>
                  <View className="flex-row flex-wrap gap-2 mt-3">
                    {!s.blocked ? (
                      <ActionButton label={s.launched ? t('trust.schools.unlaunch') : t('trust.schools.launch')}
                        tone={s.launched ? 'danger' : 'success'} disabled={busy}
                        onPress={() => run(() => supabase.rpc('admin_set_school_launch', { p_domain: s.domain, p_launched: !s.launched }),
                          s.launched ? t('trust.schools.closedDone') : t('trust.schools.launchedDone'))} />
                    ) : null}
                    {s.waitlist_contacts > 0 ? <ActionButton label={t('trust.schools.contacts')} onPress={() => showContacts(s.domain)} /> : null}
                  </View>
                  {contacts?.domain === s.domain ? (
                    <View className="mt-2">{contacts.emails.map((e) => <Text key={e} variant="footnote" selectable>{e}</Text>)}</View>
                  ) : null}
                </Panel>
              );
            })}
          </ScrollView>
        )}
      </View>
    </SafeAreaView>
  );
}
