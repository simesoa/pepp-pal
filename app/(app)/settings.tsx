import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Linking, View } from 'react-native';
import { useRouter } from 'expo-router';
import Constants from 'expo-constants';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { track } from '@/lib/analytics';
import NotificationSettings from '@/components/NotificationSettings';
import IdentitySettings from '@/components/IdentitySettings';
import PauseSettings from '@/components/PauseSettings';
import MatchPrefsSettings from '@/components/MatchPrefsSettings';
import {
  validatePasswordChange, changePassword,
  validateEmailChange, requestEmailChange, downloadMyData,
} from '@/lib/account';
import { signOutWithCleanup } from '@/lib/notifications';
import {
  Banner, Button, Card, Input, ListRow, Screen, ScreenHeader, Section, Tabs, Text, useConfirm, useToast,
} from '@/components/ui';
import { useTheme } from '@/lib/theme/ThemeContext';
import type { ThemePreference } from '@/lib/theme/theme';
import { t } from '@/lib/i18n';
import { SUPPORT_EMAIL } from '@/lib/config';
import { RESOURCES_ROUTE } from '@/lib/resources';

// Pull version info from app.json / app.config.js at build time
const APP_VERSION    = Constants.expoConfig?.version ?? '1.0.0';
const IOS_BUILD      = Constants.expoConfig?.ios?.buildNumber ?? '1';
const ANDROID_BUILD  = String(Constants.expoConfig?.android?.versionCode ?? 1);


function openSupport(subject = t('settings.support.subject')) {
  Linking.openURL(`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}`);
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return <Section title={title}><Card>{children}</Card></Section>;
}

function FormPanel({ children }: { children: React.ReactNode }) {
  return <View className="px-4 pt-2 pb-4 border-b-2 border-line bg-surface-2" style={{ gap: 12 }}>{children}</View>;
}

// ── Screen ────────────────────────────────────────────────────────────────────

export default function SettingsScreen() {
  const router = useRouter();
  const confirm = useConfirm();
  const toast = useToast();
  const { colors, preference, setPreference } = useTheme();
  const { isAdmin } = useAuth();
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [email, setEmail] = useState('');
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);
  const [panel, setPanel] = useState<'none' | 'password' | 'email'>('none');
  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [confPw, setConfPw] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => {
      setEmail(data.user?.email ?? '');
      setPendingEmail(data.user?.new_email ?? null);
    });
  }, []);

  function togglePanel(p: 'password' | 'email') {
    setPanel((cur) => (cur === p ? 'none' : p));
    setFormError(null);
    setCurPw(''); setNewPw(''); setConfPw(''); setNewEmail('');
  }

  async function submitPassword() {
    const v = validatePasswordChange(curPw, newPw, confPw);
    if (v) return setFormError(v);
    setBusy(true);
    const err = await changePassword(email, curPw, newPw);
    setBusy(false);
    if (err) return setFormError(err);
    togglePanel('password');
    toast({ tone: 'success', message: `${t('settings.account.passwordUpdatedTitle')}. ${t('settings.account.passwordUpdatedBody')}` });
  }

  async function submitEmail() {
    const v = validateEmailChange(newEmail, email);
    if (v) return setFormError(v);
    setBusy(true);
    const err = await requestEmailChange(newEmail);
    setBusy(false);
    if (err) return setFormError(err);
    setPendingEmail(newEmail.trim().toLowerCase());
    togglePanel('email');
    toast({ tone: 'success', message: t('settings.account.checkInbox'), durationMs: 8000 });
  }

  async function handleDownloadData() {
    setBusy(true);
    try {
      const err = await downloadMyData();
      if (err) toast({ tone: 'danger', message: `${t('settings.account.exportFailed')}: ${err}` });
    } catch (e: unknown) {
      toast({
        tone: 'danger',
        message: `${t('settings.account.exportFailed')}: ${e instanceof Error ? e.message : t('settings.account.exportRetry')}`,
      });
    } finally {
      setBusy(false);
    }
  }

  async function handleSignOut() {
    const ok = await confirm({
      title: t('settings.account.signOutConfirmTitle'),
      message: t('settings.account.signOutConfirmBody'),
      confirmLabel: t('settings.account.signOut'),
      destructive: true,
    });
    if (!ok) return;
    await signOutWithCleanup();
    router.replace('/(auth)/welcome');
  }

  async function handleDeleteAccount() {
    const ok = await confirm({
      title: t('settings.account.deleteConfirmTitle'),
      message: t('settings.account.deleteConfirmBody'),
      confirmLabel: t('settings.account.deleteConfirmAction'),
      destructive: true,
    });
    if (ok) await confirmDelete();
  }

  async function confirmDelete() {
    setDeletingAccount(true);
    try {
      // Preferred path: RPC (migration 005). Falls back to the Edge Function
      // only if the RPC has not been installed (native launch setup).
      const { error: rpcError } = await supabase.rpc('delete_my_account_full');
      if (rpcError) {
        const rpcMissing =
          rpcError.code === 'PGRST202' ||
          rpcError.code === '42883' ||
          /could not find the function|does not exist/i.test(rpcError.message ?? '');
        if (!rpcMissing) throw new Error(rpcError.message);
        const { error: fnError } = await supabase.functions.invoke('delete-account');
        if (fnError) throw fnError;
      }
      track('account_deleted');
      await signOutWithCleanup();
      router.replace('/(auth)/welcome');
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : t('settings.account.deleteFailedFallback');
      toast({
        tone: 'danger',
        message: `${t('settings.account.deleteFailedTitle')}: ${message}`,
        durationMs: 10000,
        actionLabel: t('settings.account.contactSupport'),
        onAction: () => openSupport(t('settings.support.deletionSubject')),
      });
    } finally {
      setDeletingAccount(false);
    }
  }

  const themeItems: { key: ThemePreference; label: string }[] = [
    { key: 'system', label: t('settings.appearance.system') },
    { key: 'light', label: t('settings.appearance.light') },
    { key: 'dark', label: t('settings.appearance.dark') },
  ];

  return (
    <>
      <Screen scroll keyboard>
        <ScreenHeader title={t('settings.title')} size="large" onBack={() => router.back()} />

        {/* Account */}
        <Group title={t('settings.sections.account')}>
          <ListRow
            icon="lock"
            title={t('settings.account.changePassword')}
            onPress={() => togglePanel('password')}
          />
          {panel === 'password' && (
            <FormPanel>
              <Input label={t('settings.account.currentPassword')} password value={curPw} onChangeText={setCurPw} autoComplete="current-password" autoCapitalize="none" />
              <Input label={t('settings.account.newPassword')} hint={t('settings.account.newPasswordHint')} password value={newPw} onChangeText={setNewPw} autoComplete="new-password" autoCapitalize="none" />
              <Input label={t('settings.account.confirmPassword')} password value={confPw} onChangeText={setConfPw} autoComplete="new-password" autoCapitalize="none" />
              {formError ? <Banner tone="danger" title={t('settings.account.errorTitle')} message={formError} /> : null}
              <Button
                label={busy ? t('settings.account.saving') : t('settings.account.updatePassword')}
                onPress={submitPassword}
                loading={busy}
              />
            </FormPanel>
          )}
          <ListRow
            icon="user"
            title={t('settings.account.changeEmail')}
            subtitle={pendingEmail ? t('settings.account.pendingEmail', { email: pendingEmail }) : email || undefined}
            onPress={() => togglePanel('email')}
          />
          {panel === 'email' && (
            <FormPanel>
              <Input
                label={t('settings.account.newEmail')}
                placeholder={t('settings.account.newEmailPlaceholder')}
                keyboardType="email-address"
                autoCapitalize="none"
                value={newEmail}
                onChangeText={setNewEmail}
                autoComplete="email"
              />
              {formError ? <Banner tone="danger" title={t('settings.account.errorTitle')} message={formError} /> : null}
              <Button
                label={busy ? t('settings.account.sending') : t('settings.account.sendLink')}
                onPress={submitEmail}
                loading={busy}
              />
            </FormPanel>
          )}
          <ListRow
            icon="logout"
            title={t('settings.account.signOut')}
            onPress={handleSignOut}
            last
          />
        </Group>

        {/* Appearance */}
        <Group title={t('settings.sections.appearance')}>
          <View className="px-4 py-4" style={{ gap: 10 }}>
            <View>
              <Text variant="bodyBold">{t('settings.appearance.theme')}</Text>
              <Text variant="caption" tone="secondary">{t('settings.appearance.themeHint')}</Text>
            </View>
            <Tabs items={themeItems} value={preference} onChange={setPreference} />
          </View>
        </Group>

        {/* Notifications (native only; renders nothing on web) */}
        <NotificationSettings />

        {/* Your Penn Pal identity (alias + school visibility) */}
        <IdentitySettings />
        {/* Take a break + soft matching preferences (migration 020) */}
        <PauseSettings />
        <MatchPrefsSettings />

        {/* Your data */}
        <Group title={t('settings.sections.privacy')}>
          <ListRow
            icon="shield"
            tile="mint"
            title={t('settings.account.download')}
            subtitle={busy ? t('settings.account.exportBusy') : t('settings.account.downloadSub')}
            onPress={busy ? undefined : handleDownloadData}
          />
          <ListRow
            icon="trash"
            title={t('settings.account.delete')}
            subtitle={t('settings.account.deleteSub')}
            onPress={handleDeleteAccount}
            destructive
            last
          />
        </Group>

        {/* Legal & Safety */}
        <Group title={t('settings.sections.legal')}>
          <ListRow icon="lock" title={t('research.consent.settingsRow')} subtitle={t('research.consent.settingsRowSub')} onPress={() => router.push('/(app)/research-consent' as never)} />
          <ListRow title={t('settings.legal.privacy')} onPress={() => router.push('/(app)/policy/privacy')} />
          <ListRow title={t('settings.legal.terms')} onPress={() => router.push('/(app)/policy/terms')} />
          <ListRow title={t('settings.legal.guidelines')} onPress={() => router.push('/(app)/policy/guidelines')} last />
        </Group>

        {/* Support */}
        <Group title={t('settings.sections.support')}>
          <ListRow icon="info" tile="mint" title={t('support.title')} onPress={() => router.push('/(app)/help')} />
          <ListRow
            icon="chat"
            tile="pink"
            title={t('settings.support.contact')}
            subtitle={SUPPORT_EMAIL}
            onPress={() => openSupport()}
          />
          <ListRow
            icon="phone"
            tile="butter"
            title={t('settings.support.crisis')}
            subtitle={t('settings.support.crisisSub')}
            onPress={() => Linking.openURL('tel:988')}
          />
          <ListRow
            icon="heart"
            tile="mint"
            title={t('resources.menu.title')}
            subtitle={t('resources.menu.subtitle')}
            onPress={() => router.push(RESOURCES_ROUTE)}
            last
          />
        </Group>

        {/* Admin panel – only visible to admins */}
        {isAdmin && (
          <Group title={t('settings.sections.admin')}>
            <ListRow
              icon="shield"
              title={t('settings.admin.dashboard')}
              subtitle={t('settings.admin.dashboardSub')}
              onPress={() => router.push('/(admin)/')}
              last
            />
          </Group>
        )}

        {/* About */}
        <Group title={t('settings.sections.about')}>
          <ListRow
            icon="sparkle"
            title={t('settings.about.howItWorks')}
            subtitle={t('settings.about.howItWorksSub')}
            onPress={() => router.push('/(app)/onboarding?replay=1')}
          />
          <ListRow
            icon="heart"
            tile="pink"
            title={t('settings.about.what')}
            subtitle={t('settings.about.whatSub')}
            onPress={() => router.push('/(app)/policy/privacy')}
          />
          <ListRow title={t('settings.about.version')} value={APP_VERSION} />
          <ListRow
            title={t('settings.about.build')}
            value={t('settings.about.buildValue', { ios: IOS_BUILD, android: ANDROID_BUILD })}
            last
          />
        </Group>

        {/* Feedback nudge */}
        <Card variant="flat" tone="butter" className="px-4 py-4 mb-4">
          <Text variant="footnote" tone="inherit" className="text-ink text-center leading-5">
            {t('settings.feedback.pilot')}{' '}
            <Text
              variant="footnote"
              tone="inherit"
              className="text-ink underline"
              accessibilityRole="link"
              onPress={() => openSupport(t('settings.support.feedbackSubject'))}
            >
              {t('settings.feedback.cta')}
            </Text>
          </Text>
        </Card>
      </Screen>

      {deletingAccount && (
        <View
          className="absolute inset-0 items-center justify-center"
          style={{ backgroundColor: `${colors.overlay}99` }}
          accessibilityViewIsModal
          accessibilityLiveRegion="assertive"
        >
          <View
            className="bg-surface border-[2.5px] border-line rounded-card px-8 py-6 items-center"
            accessible
            accessibilityLabel={t('settings.account.deleting')}
            accessibilityState={{ busy: true }}
          >
            <ActivityIndicator color={colors.accent} />
            <Text variant="bodyBold" className="mt-3">{t('settings.account.deleting')}</Text>
          </View>
        </View>
      )}
    </>
  );
}
