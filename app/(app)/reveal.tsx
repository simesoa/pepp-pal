import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  SafeAreaView,
  ScrollView,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { track } from '@/lib/analytics';
import { useRevealStatus, RevealStatus } from '@/hooks/useRevealStatus';

function formatDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
}

export default function RevealScreen() {
  const { pairId } = useLocalSearchParams<{ pairId: string }>();
  const router = useRouter();
  const { status, error, refresh, setStatus } = useRevealStatus(pairId ?? null, 10000);
  const [name, setName] = useState('');
  const [contact, setContact] = useState('');
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (status?.my_opted_in) {
      setName(status.my_first_name ?? '');
      setContact(status.my_contact ?? '');
    }
    // Only seed the inputs when opt-in state changes, not on every poll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status?.my_opted_in]);

  async function call(
    fn: 'request_reveal' | 'withdraw_reveal' | 'confirm_reveal',
    args: Record<string, unknown>,
    action: string,
  ) {
    setBusy(true);
    const { data, error: err } = await supabase.rpc(fn, args);
    setBusy(false);
    if (err) {
      Alert.alert('Something went wrong', err.message, [{ text: 'OK' }]);
      refresh();
      return false;
    }
    setStatus(data as RevealStatus);
    track('reveal', { action });
    return true;
  }

  async function handleOptIn() {
    if (!pairId || !name.trim()) return;
    const ok = await call(
      'request_reveal',
      { p_pair_id: pairId, p_first_name: name.trim(), p_contact: contact.trim() || null },
      'opt_in',
    );
    if (ok) setEditing(false);
  }

  function handleWithdraw() {
    if (!pairId) return;
    Alert.alert(
      'Withdraw opt-in?',
      "Your Penn Pal won't be able to see anything you entered. You can opt in again later.",
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Withdraw',
          style: 'destructive',
          onPress: () => call('withdraw_reveal', { p_pair_id: pairId }, 'withdraw'),
        },
      ],
    );
  }

  const Header = (
    <TouchableOpacity onPress={() => router.back()} className="mb-4">
      <Text className="text-penn-accent text-base">← Back</Text>
    </TouchableOpacity>
  );

  let body: React.ReactNode;

  if (!status) {
    body = error ? (
      <Text className="text-penn-muted text-[14px]">
        Could not load reveal info right now. Please try again later.
      </Text>
    ) : (
      <ActivityIndicator color="#7c6af7" />
    );
  } else if (status.revealed) {
    body = (
      <>
        <Text className="text-penn-text text-2xl font-semibold mb-2">You're revealed 🎓</Text>
        <Text className="text-penn-muted text-[14px] leading-6 mb-5">
          You both chose to share. Here's what your Penn Pal shared with you.
        </Text>
        <View className="bg-penn-card border border-penn-border rounded-2xl p-5 mb-4">
          <Text className="text-penn-muted text-xs mb-1">First name</Text>
          <Text className="text-penn-text text-lg mb-4">{status.partner_first_name}</Text>
          <Text className="text-penn-muted text-xs mb-1">Contact</Text>
          <Text className="text-penn-text text-lg">
            {status.partner_contact || 'They chose not to share contact info'}
          </Text>
        </View>
        <Text className="text-penn-muted text-[13px] leading-5 mb-5">
          Your chat continues, and the identity filter is relaxed for this conversation only.
        </Text>
        {!status.confirmed && (
          <TouchableOpacity
            className="bg-penn-accent rounded-2xl py-4 items-center"
            disabled={busy}
            onPress={() => pairId && call('confirm_reveal', { p_pair_id: pairId }, 'confirm')}
          >
            <Text className="text-white font-semibold text-base">Got it</Text>
          </TouchableOpacity>
        )}
      </>
    );
  } else if (!status.available) {
    body = (
      <>
        <Text className="text-penn-text text-2xl font-semibold mb-2">Graduation reveal</Text>
        <Text className="text-penn-muted text-[14px] leading-6 mb-4">
          On graduation day you and your Penn Pal can choose to meet. The reveal opens on{' '}
          <Text className="text-penn-text">{formatDate(status.available_on)}</Text>. It only
          happens if you both opt in, and each of you decides what to share.
        </Text>
        <Text className="text-penn-muted text-[13px] leading-5">
          Until then, keep chatting. Sharing names, contacts or handles in chat stays blocked.
        </Text>
      </>
    );
  } else if (status.my_opted_in && !editing) {
    body = (
      <>
        <Text className="text-penn-text text-2xl font-semibold mb-2">Waiting for them</Text>
        <Text className="text-penn-muted text-[14px] leading-6 mb-4">
          You've opted in. Nothing is shared until your Penn Pal opts in too, and we won't say
          whether they have. You can change or withdraw your choice until you're both in.
        </Text>
        <View className="bg-penn-card border border-penn-border rounded-2xl p-5 mb-5">
          <Text className="text-penn-muted text-xs mb-1">You'll share</Text>
          <Text className="text-penn-text text-base">{status.my_first_name}</Text>
          {!!status.my_contact && (
            <Text className="text-penn-text text-base mt-1">{status.my_contact}</Text>
          )}
        </View>
        <TouchableOpacity
          className="bg-penn-border rounded-2xl py-4 items-center mb-3"
          onPress={() => setEditing(true)}
          disabled={busy}
        >
          <Text className="text-penn-text font-medium">Edit what I share</Text>
        </TouchableOpacity>
        <TouchableOpacity
          className="rounded-2xl py-4 items-center"
          onPress={handleWithdraw}
          disabled={busy}
        >
          <Text className="text-red-400 font-medium">Withdraw opt-in</Text>
        </TouchableOpacity>
      </>
    );
  } else {
    body = (
      <>
        <Text className="text-penn-text text-2xl font-semibold mb-2">Graduation reveal</Text>
        <Text className="text-penn-muted text-[14px] leading-6 mb-5">
          Congrats, it's time. If you both opt in, you'll see what each other chose to share.
          Opting in is private: your Penn Pal can't see anything unless they opt in too. Until
          you're both in, you can change or withdraw. After that, it's final.
        </Text>
        <Text className="text-penn-muted text-xs mb-1">First name (required)</Text>
        <TextInput
          className="bg-penn-card border border-penn-border rounded-xl px-4 py-3 text-penn-text text-[15px] mb-4"
          placeholder="First name"
          placeholderTextColor="#6b6880"
          value={name}
          onChangeText={setName}
          maxLength={40}
          autoCapitalize="words"
        />
        <Text className="text-penn-muted text-xs mb-1">Email or handle (optional)</Text>
        <TextInput
          className="bg-penn-card border border-penn-border rounded-xl px-4 py-3 text-penn-text text-[15px] mb-2"
          placeholder="you@example.com or @handle"
          placeholderTextColor="#6b6880"
          value={contact}
          onChangeText={setContact}
          maxLength={100}
          autoCapitalize="none"
          autoCorrect={false}
        />
        <Text className="text-penn-muted text-[12px] mb-6">
          Only shared if you both opt in. The chat identity filter doesn't apply here.
        </Text>
        <TouchableOpacity
          className={`rounded-2xl py-4 items-center ${
            name.trim() && !busy ? 'bg-penn-accent' : 'bg-penn-border'
          }`}
          onPress={handleOptIn}
          disabled={!name.trim() || busy}
        >
          {busy ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <Text className="text-white font-semibold text-base">
              {status.my_opted_in ? 'Save changes' : 'Opt in to reveal'}
            </Text>
          )}
        </TouchableOpacity>
        {editing && (
          <TouchableOpacity className="py-4 items-center" onPress={() => setEditing(false)}>
            <Text className="text-penn-muted">Cancel</Text>
          </TouchableOpacity>
        )}
      </>
    );
  }

  return (
    <SafeAreaView className="flex-1 bg-penn-bg">
      <ScrollView className="flex-1 px-6 pt-6" contentContainerStyle={{ paddingBottom: 40 }}>
        {Header}
        {body}
      </ScrollView>
    </SafeAreaView>
  );
}
