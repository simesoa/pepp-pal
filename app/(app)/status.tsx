/**
 * Status router screen.
 * Ensures the public.users row exists, then routes to /waiting or /chat.
 *
 * Distinguishes four situations (see docs/qa-testing.md §13):
 *   - row exists            -> route to waiting/chat
 *   - row missing           -> register using grad year from auth metadata /
 *                              local storage, else ask the user for it
 *   - query/registration
 *     fails                 -> show a specific error (network / permission /
 *                              schema) with Retry + Sign out
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  ActivityIndicator,
  TouchableOpacity,
  SafeAreaView,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import { ErrorState } from '@/components/ErrorState';
import { getPairStaleness, rematchIfStale } from '@/lib/matching';
import {
  ClassifiedError,
  classifyError,
  clearPendingRegistration,
  findKnownRegistration,
  isValidGradYear,
  logSupabaseError,
  registerUser,
  MIN_GRAD_YEAR,
} from '@/lib/registration';
import { signOutWithCleanup } from '@/lib/notifications';
import { useUnread } from '@/hooks/useUnread';

type ViewState =
  | { kind: 'loading'; label: string }
  | { kind: 'needGradYear'; email: string; prompt: string | null }
  | { kind: 'stale'; pairId: string; days: number }
  | { kind: 'error'; error: ClassifiedError };

const YEAR_OPTIONS = Array.from(
  { length: 8 },
  (_, i) => Math.max(new Date().getFullYear(), MIN_GRAD_YEAR) + i,
);

export default function StatusScreen() {
  const router = useRouter();
  const { userId } = useAuth();
  const [view, setView] = useState<ViewState>({ kind: 'loading', label: 'Loading…' });
  // Unread badge on the "Keep my current chat" entry (only needed in the stale view)
  const { count: unread } = useUnread(view.kind === 'stale');
  const [selectedYear, setSelectedYear] = useState<number | null>(null);
  const [yearError, setYearError] = useState('');
  const [saving, setSaving] = useState(false);
  const running = useRef(false);

  const routeFor = useCallback(
    (row: { status: string; pair_id: string | null }) => {
      if (row.status === 'matched' && row.pair_id) {
        const pairId = row.pair_id;
        // Offer (never force) a fresh start when both sides have been silent
        // for a long time. Falls through to chat if the RPC is unavailable.
        getPairStaleness().then((s) => {
          if (s?.stale) {
            setView({ kind: 'stale', pairId, days: s.daysSilent });
          } else {
            router.replace({ pathname: '/(app)/chat', params: { pairId } });
          }
        });
      } else {
        router.replace('/(app)/waiting');
      }
    },
    [router],
  );

  const fetchRow = useCallback(async () => {
    if (!userId) return { row: null, error: null };
    const { data, error } = await supabase
      .from('users')
      .select('status, pair_id')
      .eq('id', userId)
      .maybeSingle();
    if (error) logSupabaseError('select from users (status screen)', error);
    return { row: data, error };
  }, [userId]);

  /** Register with a known grad year, then route. */
  const finishRegistration = useCallback(
    async (email: string, gradYear: number, prompt: string | null) => {
      if (!userId) return;
      setView({ kind: 'loading', label: 'Finishing account setup…' });
      const err = await registerUser(userId, email, gradYear, prompt);
      if (err) {
        setView({ kind: 'error', error: err });
        return;
      }
      await clearPendingRegistration();
      const { row, error } = await fetchRow();
      if (error) {
        setView({ kind: 'error', error: classifyError(error) });
      } else if (row) {
        routeFor(row);
      } else {
        // Registration "succeeded" but the row still isn't readable – RLS.
        console.warn('[pennpal] users row not visible after registration (RLS select?)');
        setView({
          kind: 'error',
          error: {
            kind: 'permission',
            title: 'Permission problem',
            message:
              "Your profile was saved but couldn't be read back. Try signing out and back in, or contact support.",
          },
        });
      }
    },
    [userId, fetchRow, routeFor],
  );

  const bootstrap = useCallback(async () => {
    if (!userId || running.current) return;
    running.current = true;
    try {
      setView({ kind: 'loading', label: 'Loading…' });
      const { row, error } = await fetchRow();

      if (error) {
        setView({ kind: 'error', error: classifyError(error) });
        return;
      }
      if (row) {
        routeFor(row);
        return;
      }

      // No row: registration never completed (email confirmation gap, or
      // an account created before the fixes).
      console.warn('[pennpal] no public.users row for', userId, '– attempting recovery');
      const known = await findKnownRegistration();
      if (known.gradYear) {
        await finishRegistration(known.email, known.gradYear, known.prompt);
      } else {
        setView({ kind: 'needGradYear', email: known.email, prompt: known.prompt });
      }
    } finally {
      running.current = false;
    }
  }, [userId, fetchRow, routeFor, finishRegistration]);

  useEffect(() => {
    bootstrap();
  }, [bootstrap]);

  async function submitGradYear() {
    if (view.kind !== 'needGradYear') return;
    if (!isValidGradYear(selectedYear)) {
      setYearError('Please select your graduation year');
      return;
    }
    setSaving(true);
    try {
      await finishRegistration(view.email, selectedYear, view.prompt);
    } finally {
      setSaving(false);
    }
  }

  async function acceptRematch() {
    setSaving(true);
    try {
      const ok = await rematchIfStale();
      if (ok) {
        await bootstrap();
      } else {
        setView({
          kind: 'error',
          error: {
            kind: 'unknown',
            title: 'Could not find a new Penn Pal',
            message: 'Please try again in a moment.',
          },
        });
      }
    } finally {
      setSaving(false);
    }
  }

  const signOutLink = (
    <View className="pb-8 items-center">
      <TouchableOpacity onPress={() => signOutWithCleanup()}>
        <Text className="text-penn-muted text-sm">Sign out</Text>
      </TouchableOpacity>
    </View>
  );

  if (view.kind === 'error') {
    return (
      <SafeAreaView className="flex-1 bg-penn-bg">
        <ErrorState
          title={view.error.title}
          message={view.error.message}
          retryLabel="Retry"
          onRetry={bootstrap}
        />
        {signOutLink}
      </SafeAreaView>
    );
  }

  if (view.kind === 'stale') {
    const pairId = view.pairId;
    return (
      <SafeAreaView className="flex-1 bg-penn-bg">
        <View className="flex-1 px-6 justify-center">
          <Text className="text-penn-text text-2xl font-bold mb-2">It's been quiet</Text>
          <Text className="text-penn-muted text-base mb-6">
            There haven't been any messages in your chat for {view.days} days. You can keep
            chatting, or start fresh with a new Penn Pal. Your current chat will be closed.
          </Text>
          <TouchableOpacity
            className={`rounded-2xl py-4 items-center ${
              saving ? 'bg-penn-accent-muted' : 'bg-penn-accent'
            }`}
            onPress={acceptRematch}
            disabled={saving}
            activeOpacity={0.85}
          >
            {saving ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text className="text-white font-semibold text-base">Find a new Penn Pal</Text>
            )}
          </TouchableOpacity>
          <TouchableOpacity
            className="items-center mt-5"
            onPress={() => router.replace({ pathname: '/(app)/chat', params: { pairId } })}
            disabled={saving}
          >
            <Text className="text-penn-muted text-sm">
              Keep my current chat{unread > 0 ? ` (${unread} unread)` : ''}
            </Text>
          </TouchableOpacity>
        </View>
        {signOutLink}
      </SafeAreaView>
    );
  }

  if (view.kind === 'needGradYear') {
    return (
      <SafeAreaView className="flex-1 bg-penn-bg">
        <View className="flex-1 px-6 justify-center">
          <Text className="text-penn-text text-2xl font-bold mb-2">One last step</Text>
          <Text className="text-penn-muted text-base mb-6">
            We couldn't find your graduation year. Pick it below so we can match you with
            someone in your class.
          </Text>
          <View className="flex-row flex-wrap gap-2 mb-2">
            {YEAR_OPTIONS.map((year) => (
              <TouchableOpacity
                key={year}
                onPress={() => {
                  setSelectedYear(year);
                  setYearError('');
                }}
                className={`px-4 py-2.5 rounded-xl border ${
                  selectedYear === year
                    ? 'bg-penn-accent border-penn-accent'
                    : 'bg-penn-surface border-penn-border'
                }`}
              >
                <Text
                  className={`text-sm font-medium ${
                    selectedYear === year ? 'text-white' : 'text-penn-muted'
                  }`}
                >
                  {year}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
          {yearError ? <Text className="text-red-400 text-xs mb-2">{yearError}</Text> : null}
          <TouchableOpacity
            className={`rounded-2xl py-4 items-center mt-6 ${
              saving ? 'bg-penn-accent-muted' : 'bg-penn-accent'
            }`}
            onPress={submitGradYear}
            disabled={saving}
            activeOpacity={0.85}
          >
            {saving ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text className="text-white font-semibold text-base">Find my Penn Pal</Text>
            )}
          </TouchableOpacity>
        </View>
        {signOutLink}
      </SafeAreaView>
    );
  }

  return (
    <View className="flex-1 bg-penn-bg items-center justify-center gap-4">
      <ActivityIndicator size="large" color="#7c6af7" />
      <Text className="text-penn-muted text-sm">{view.label}</Text>
    </View>
  );
}
