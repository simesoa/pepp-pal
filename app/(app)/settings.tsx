import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  SafeAreaView,
  ScrollView,
  Alert,
  ActivityIndicator,
  Linking,
  TextInput,
} from 'react-native';
import { useRouter } from 'expo-router';
import Constants from 'expo-constants';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { track } from '@/lib/analytics';
import {
  validatePasswordChange, changePassword,
  validateEmailChange, requestEmailChange, downloadMyData,
} from '@/lib/account';

// Pull version info from app.json / app.config.js at build time
const APP_VERSION    = Constants.expoConfig?.version ?? '1.0.0';
const IOS_BUILD      = Constants.expoConfig?.ios?.buildNumber ?? '1';
const ANDROID_BUILD  = String(Constants.expoConfig?.android?.versionCode ?? 1);

const SUPPORT_EMAIL = 'support@pennpal.app';

function openSupport(subject = 'Penn Pal Support') {
  Linking.openURL(`mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent(subject)}`);
}

// ── Shared components ─────────────────────────────────────────────────────────

interface RowProps {
  label: string;
  sublabel?: string;
  onPress: () => void;
  destructive?: boolean;
  rightLabel?: string;
  disabled?: boolean;
}

function SettingsRow({
  label, sublabel, onPress, destructive = false, rightLabel, disabled,
}: RowProps) {
  return (
    <TouchableOpacity
      className="flex-row items-center justify-between py-4 border-b border-penn-border last:border-0"
      onPress={onPress}
      activeOpacity={0.7}
      disabled={disabled}
    >
      <View className="flex-1 pr-2">
        <Text
          className={`text-[15px] font-medium ${destructive ? 'text-red-400' : 'text-penn-text'} ${disabled ? 'opacity-40' : ''}`}
        >
          {label}
        </Text>
        {sublabel ? (
          <Text className="text-penn-muted text-xs mt-0.5 leading-4">{sublabel}</Text>
        ) : null}
      </View>
      {rightLabel !== undefined ? (
        <Text className="text-penn-muted text-sm shrink-0">{rightLabel}</Text>
      ) : (
        <Text className="text-penn-muted text-base ml-2 shrink-0">›</Text>
      )}
    </TouchableOpacity>
  );
}

function SectionHeader({ title }: { title: string }) {
  return (
    <Text className="text-penn-muted text-xs uppercase tracking-wider mt-7 mb-2 px-0">
      {title}
    </Text>
  );
}

function Field(props: React.ComponentProps<typeof TextInput>) {
  return (
    <TextInput
      placeholderTextColor="#6b6b80"
      autoCapitalize="none"
      className="bg-penn-card border border-penn-border rounded-xl px-4 py-3 text-penn-text mb-2"
      {...props}
    />
  );
}

// ── Screen ────────────────────────────────────────────────────────────────────

export default function SettingsScreen() {
  const router = useRouter();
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
    Alert.alert('Password updated', 'Your password has been changed.');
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
    Alert.alert('Check your inbox', 'We sent a confirmation link. Your email changes once you confirm it.');
  }

  async function handleDownloadData() {
    setBusy(true);
    try {
      const err = await downloadMyData();
      if (err) Alert.alert('Could not export data', err);
    } catch (e: unknown) {
      Alert.alert('Could not export data', e instanceof Error ? e.message : 'Please try again.');
    } finally {
      setBusy(false);
    }
  }

  async function handleSignOut() {
    Alert.alert('Sign out', 'Are you sure?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Sign out',
        style: 'destructive',
        onPress: async () => {
          await supabase.auth.signOut();
          router.replace('/(auth)/welcome');
        },
      },
    ]);
  }

  async function handleDeleteAccount() {
    Alert.alert(
      'Delete account',
      'This permanently removes your account.\n\nYour conversation with your current Penn Pal will be deleted, and they will be matched with someone new. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete my account', style: 'destructive', onPress: confirmDelete },
      ],
    );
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
      await supabase.auth.signOut();
      router.replace('/(auth)/welcome');
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : 'Deletion failed. Please try again or contact support.';
      Alert.alert('Could not delete account', message, [
        { text: 'OK' },
        { text: 'Contact support', onPress: () => openSupport('Account Deletion Issue') },
      ]);
    } finally {
      setDeletingAccount(false);
    }
  }

  return (
    <SafeAreaView className="flex-1 bg-penn-bg">
      <ScrollView
        className="flex-1 px-6"
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: 40 }}
      >
        {/* Header */}
        <View className="flex-row items-center pt-4 pb-2">
          <TouchableOpacity
            onPress={() => router.back()}
            hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            className="mr-4"
          >
            <Text className="text-penn-accent text-base">← Back</Text>
          </TouchableOpacity>
          <Text className="text-penn-text text-xl font-bold">Settings</Text>
        </View>

        {/* Account */}
        <SectionHeader title="Account" />
        <View className="bg-penn-surface rounded-2xl px-4">
          <SettingsRow
            label="Change password"
            onPress={() => togglePanel('password')}
          />
          {panel === 'password' && (
            <View className="pb-4">
              <Field placeholder="Current password" secureTextEntry value={curPw} onChangeText={setCurPw} autoComplete="current-password" />
              <Field placeholder="New password (8+ characters)" secureTextEntry value={newPw} onChangeText={setNewPw} autoComplete="new-password" />
              <Field placeholder="Confirm new password" secureTextEntry value={confPw} onChangeText={setConfPw} autoComplete="new-password" />
              {formError ? <Text className="text-red-400 text-xs mb-2">{formError}</Text> : null}
              <TouchableOpacity className="bg-penn-accent rounded-xl py-3 items-center" onPress={submitPassword} disabled={busy}>
                <Text className="text-white font-semibold">{busy ? 'Saving…' : 'Update password'}</Text>
              </TouchableOpacity>
            </View>
          )}
          <SettingsRow
            label="Change email"
            sublabel={pendingEmail ? `Pending confirmation: ${pendingEmail}` : email || undefined}
            onPress={() => togglePanel('email')}
          />
          {panel === 'email' && (
            <View className="pb-4">
              <Field placeholder="you@university.edu" keyboardType="email-address" value={newEmail} onChangeText={setNewEmail} autoComplete="email" />
              {formError ? <Text className="text-red-400 text-xs mb-2">{formError}</Text> : null}
              <TouchableOpacity className="bg-penn-accent rounded-xl py-3 items-center" onPress={submitEmail} disabled={busy}>
                <Text className="text-white font-semibold">{busy ? 'Sending…' : 'Send confirmation link'}</Text>
              </TouchableOpacity>
            </View>
          )}
          {/* TODO(push worker B): mount <NotificationSettings /> from
              components/NotificationSettings.tsx here once it lands on the base branch. */}
          <SettingsRow
            label="Download my data"
            sublabel="A JSON copy of your profile, messages you sent, reports and activity"
            onPress={handleDownloadData}
            disabled={busy}
          />
          <SettingsRow label="Sign out" onPress={handleSignOut} />
          <SettingsRow
            label="Delete account"
            sublabel="Deletes your data and login permanently"
            onPress={handleDeleteAccount}
            destructive
          />
        </View>

        {/* Legal & Safety */}
        <SectionHeader title="Legal & Safety" />
        <View className="bg-penn-surface rounded-2xl px-4">
          <SettingsRow
            label="Privacy Policy"
            onPress={() => router.push('/(app)/policy/privacy')}
          />
          <SettingsRow
            label="Terms of Service"
            onPress={() => router.push('/(app)/policy/terms')}
          />
          <SettingsRow
            label="Community Guidelines"
            onPress={() => router.push('/(app)/policy/guidelines')}
          />
        </View>

        {/* Support */}
        <SectionHeader title="Support" />
        <View className="bg-penn-surface rounded-2xl px-4">
          <SettingsRow
            label="Contact support"
            sublabel={SUPPORT_EMAIL}
            onPress={() => openSupport()}
          />
          <SettingsRow
            label="Crisis resources"
            sublabel="Call or text 988 · Text HOME to 741741"
            onPress={() => Linking.openURL('tel:988')}
          />
        </View>

        {/* Admin panel – only visible to admins */}
        {isAdmin && (
          <>
            <SectionHeader title="Admin" />
            <View className="bg-penn-surface rounded-2xl px-4">
              <SettingsRow
                label="Admin dashboard"
                sublabel="Stats, reports, users, moderation"
                onPress={() => router.push('/(admin)/')}
              />
            </View>
          </>
        )}

        {/* About */}
        <SectionHeader title="About Penn Pal" />
        <View className="bg-penn-surface rounded-2xl px-4">
          <SettingsRow
            label="How Penn Pal works"
            sublabel="Anonymity, the identity filter, safety and the reveal"
            onPress={() => router.push('/(app)/onboarding?replay=1')}
          />
          <SettingsRow
            label="What is Penn Pal?"
            sublabel="One anonymous partner. Your whole college journey."
            onPress={() => router.push('/(app)/policy/privacy')}
            rightLabel=""
          />
        </View>
        <View className="bg-penn-surface rounded-2xl px-4 mt-1">
          <View className="py-4 border-b border-penn-border flex-row justify-between">
            <Text className="text-penn-text text-[15px] font-medium">Version</Text>
            <Text className="text-penn-muted text-sm">{APP_VERSION}</Text>
          </View>
          <View className="py-4 flex-row justify-between">
            <Text className="text-penn-text text-[15px] font-medium">Build</Text>
            <Text className="text-penn-muted text-sm">
              iOS {IOS_BUILD} · Android {ANDROID_BUILD}
            </Text>
          </View>
        </View>

        {/* Feedback nudge */}
        <View className="mt-6 bg-penn-card rounded-2xl px-4 py-4 border border-penn-border">
          <Text className="text-penn-muted text-[13px] leading-5 text-center">
            Penn Pal is in early pilot.{'\n'}
            Questions or feedback?{' '}
            <Text
              className="text-penn-accent"
              onPress={() => openSupport('Penn Pal Feedback')}
            >
              Drop us a note.
            </Text>
          </Text>
        </View>
      </ScrollView>

      {deletingAccount && (
        <View className="absolute inset-0 bg-black/60 items-center justify-center">
          <View className="bg-penn-surface rounded-2xl px-8 py-6 items-center">
            <ActivityIndicator color="#7c6af7" />
            <Text className="text-penn-text text-[15px] mt-3">Deleting account…</Text>
          </View>
        </View>
      )}
    </SafeAreaView>
  );
}
