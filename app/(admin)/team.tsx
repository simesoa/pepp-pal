/**
 * Admin – team roles, ban-evasion flags, ban appeals, terms version (migration 019).
 * Roles/appeal decisions/terms bump are admin-only (the server enforces it);
 * moderators see flags and appeals read-only plus flag review.
 */
import React, { useCallback, useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { AdminHeader } from '@/components/admin/AdminUi';
import {
  ActionButton, Banner, ChoiceRow, Input, LoadingState, Panel, Pill, Text, useConfirm, useToast,
} from '@/components/ui';
import { formatDate } from '@/lib/format';
import { t, type TranslationKey } from '@/lib/i18n';
import type { StaffRole } from '@/lib/trust';

interface RoleRow { user_id: string; email: string; role: StaffRole; granted_at: string | null }
interface FlagRow { id: string; email: string; details: { minutes_after_ban?: number }; created_at: string }
interface AppealRow { id: string; email: string; message: string; created_at: string }

const ROLE_KEY: Record<StaffRole, TranslationKey> = {
  admin: 'trust.team.roleAdmin',
  moderator: 'trust.team.roleModerator',
  read_only_analyst: 'trust.team.roleAnalyst',
};

function errorKey(message: string): TranslationKey {
  if (message.includes('user_not_found')) return 'trust.team.errUser';
  if (message.includes('last_admin')) return 'trust.team.errLast';
  return 'trust.team.errGeneric';
}

export default function AdminTeamScreen() {
  const router = useRouter();
  const toast = useToast();
  const confirm = useConfirm();
  const { adminRole } = useAuth();
  const isAdmin = adminRole === 'admin';
  const [roles, setRoles] = useState<RoleRow[]>([]);
  const [flags, setFlags] = useState<FlagRow[]>([]);
  const [appeals, setAppeals] = useState<AppealRow[]>([]);
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<StaffRole>('moderator');
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const [f, a, r] = await Promise.all([
      supabase.rpc('admin_get_ban_evasion_flags', { p_status: 'open' }),
      supabase.rpc('admin_get_appeals', { p_status: 'open' }),
      isAdmin ? supabase.rpc('admin_list_roles') : Promise.resolve({ data: [], error: null }),
    ]);
    const err = f.error ?? a.error ?? r.error;
    if (err) { setError(err.message); setLoaded(true); return; }
    setError(null);
    setFlags((f.data ?? []) as FlagRow[]);
    setAppeals((a.data ?? []) as AppealRow[]);
    setRoles((r.data ?? []) as RoleRow[]);
    setLoaded(true);
  }, [isAdmin]);

  useEffect(() => { load(); }, [load]);

  async function run(fn: () => PromiseLike<{ error: { message: string } | null }>, okMsg: string) {
    setBusy(true);
    const { error: e } = await fn();
    setBusy(false);
    if (e) { toast({ message: t(errorKey(e.message)), tone: 'danger' }); return; }
    toast({ message: okMsg, tone: 'success' });
    load();
  }

  async function revoke(r: RoleRow) {
    const ok = await confirm({
      title: t('trust.team.revokeConfirm'), message: t('trust.team.revokeConfirmBody'),
      confirmLabel: t('trust.team.revoke'), destructive: true,
    });
    if (ok) run(() => supabase.rpc('admin_revoke_role', { p_user_id: r.user_id }), t('trust.team.revoked'));
  }

  async function bumpTerms() {
    setBusy(true);
    const { data, error: e } = await supabase.rpc('admin_bump_terms_version');
    setBusy(false);
    if (e) { toast({ message: t('trust.team.errGeneric'), tone: 'danger' }); return; }
    toast({ message: t('trust.team.termsBumped', { version: String(data) }), tone: 'success' });
  }

  return (
    <SafeAreaView className="flex-1 bg-bg">
      <View className="flex-1 w-full self-center" style={{ maxWidth: 720 }}>
        <View className="px-4">
          <AdminHeader title={t('trust.team.title')} onBack={() => router.back()} />
        </View>
        {error ? (
          <View className="mx-4 mt-2"><Banner tone="danger" message={error} actionLabel={t('admin.common.retry')} onAction={load} /></View>
        ) : null}
        {!loaded ? <LoadingState label={t('admin.common.loading')} /> : (
          <ScrollView contentContainerStyle={{ padding: 16 }}>
            {isAdmin ? (
              <>
                <Panel title={t('trust.team.title')}>
                  <Text variant="footnote" tone="secondary" className="mb-3">{t('trust.team.intro')}</Text>
                  {roles.length === 0 ? <Text variant="footnote">{t('trust.team.empty')}</Text> : null}
                  {roles.map((r) => (
                    <View key={r.user_id} className="flex-row items-center py-2 border-b border-border"
                      accessible accessibilityLabel={t('trust.team.rowA11y', { email: r.email, role: t(ROLE_KEY[r.role]) })}>
                      <View className="flex-1 mr-2"><Text variant="footnote" numberOfLines={1}>{r.email}</Text></View>
                      <Pill label={t(ROLE_KEY[r.role])} tone={r.role === 'admin' ? 'accent' : 'neutral'} />
                      <View className="ml-2">
                        <ActionButton label={t('trust.team.revoke')} tone="danger" disabled={busy} onPress={() => revoke(r)} />
                      </View>
                    </View>
                  ))}
                  <View className="mt-4">
                    <Input label={t('trust.team.emailLabel')} value={email} onChangeText={setEmail}
                      autoCapitalize="none" autoCorrect={false} keyboardType="email-address" className="mb-3" />
                    <Text variant="footnote" className="mb-2">{t('trust.team.roleLabel')}</Text>
                    <ChoiceRow
                      label={t('trust.team.roleLabel')} value={role} onChange={setRole}
                      items={[
                        { key: 'moderator', label: t('trust.team.roleModerator') },
                        { key: 'read_only_analyst', label: t('trust.team.roleAnalyst') },
                        { key: 'admin', label: t('trust.team.roleAdmin') },
                      ]}
                    />
                    <View className="mt-3 self-start">
                      <ActionButton label={t('trust.team.assign')} disabled={busy || !email.trim()}
                        onPress={() => run(() => supabase.rpc('admin_set_role', { p_email: email.trim(), p_role: role }), t('trust.team.assigned'))} />
                    </View>
                  </View>
                </Panel>

                <Panel title={t('trust.team.termsTitle')}>
                  <Text variant="footnote" tone="secondary" className="mb-3">{t('trust.team.termsBody')}</Text>
                  <View className="self-start"><ActionButton label={t('trust.team.termsBump')} disabled={busy} onPress={bumpTerms} /></View>
                </Panel>
              </>
            ) : null}

            <Panel title={t('trust.team.flagsTitle')}>
              <Text variant="footnote" tone="secondary" className="mb-3">{t('trust.team.flagsBody')}</Text>
              {flags.length === 0 ? <Text variant="footnote">{t('trust.team.flagsEmpty')}</Text> : null}
              {flags.map((f) => (
                <View key={f.id} className="py-2 border-b border-border">
                  <Text variant="footnote" className="mb-2">
                    {t('trust.team.flagItem', { email: f.email, minutes: f.details?.minutes_after_ban ?? 0 })}
                  </Text>
                  <View className="flex-row gap-2">
                    <ActionButton label={t('trust.team.flagReview')} disabled={busy}
                      onPress={() => run(() => supabase.rpc('admin_update_ban_evasion_flag', { p_flag_id: f.id, p_status: 'reviewed' }), t('trust.team.appealResolved'))} />
                    <ActionButton label={t('trust.team.flagDismiss')} disabled={busy}
                      onPress={() => run(() => supabase.rpc('admin_update_ban_evasion_flag', { p_flag_id: f.id, p_status: 'dismissed' }), t('trust.team.appealResolved'))} />
                  </View>
                </View>
              ))}
            </Panel>

            <Panel title={t('trust.team.appealsTitle')}>
              {appeals.length === 0 ? <Text variant="footnote">{t('trust.team.appealsEmpty')}</Text> : null}
              {appeals.map((a) => (
                <View key={a.id} className="py-2 border-b border-border">
                  <Text variant="caption" tone="secondary">{a.email} · {formatDate(a.created_at)}</Text>
                  <Text variant="body" className="my-1">{a.message}</Text>
                  {isAdmin ? (
                    <View className="flex-row gap-2">
                      <ActionButton label={t('trust.team.appealUphold')} disabled={busy}
                        onPress={() => run(() => supabase.rpc('admin_resolve_appeal', { p_appeal_id: a.id, p_decision: 'upheld' }), t('trust.team.appealResolved'))} />
                      <ActionButton label={t('trust.team.appealOverturn')} tone="success" disabled={busy}
                        onPress={() => run(() => supabase.rpc('admin_resolve_appeal', { p_appeal_id: a.id, p_decision: 'overturned' }), t('trust.team.appealResolved'))} />
                    </View>
                  ) : null}
                </View>
              ))}
            </Panel>
          </ScrollView>
        )}
      </View>
    </SafeAreaView>
  );
}
