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
import { View, ActivityIndicator } from 'react-native';
import { Screen, Text, Button, Chip } from '@/components/ui';
import { useTheme } from '@/lib/theme/ThemeContext';
import { t } from '@/lib/i18n';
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
  const [view, setView] = useState<ViewState>({ kind: 'loading', label: t('status.loading') });
  // Unread badge on the "Keep my current chat" entry (only needed in the stale view)
  const { count: unread } = useUnread(view.kind === 'stale');
  const [selectedYear, setSelectedYear] = useState<number | null>(null);
  const [yearError, setYearError] = useState('');
  const [saving, setSaving] = useState(false);
  const running = useRef(false);
  const { colors } = useTheme();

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
      setView({ kind: 'loading', label: t('status.finishing') });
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
            title: t('status.error.permissionTitle'),
            message: t('status.error.readBackMessage'),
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
      setView({ kind: 'loading', label: t('status.loading') });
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
      setYearError(t('status.gradYear.required'));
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
            title: t('status.error.notFoundTitle'),
            message: t('status.error.notFoundMessage'),
          },
        });
      }
    } finally {
      setSaving(false);
    }
  }

  const signOutLink = (
    <View className="pb-4 pt-4 flex-row justify-center">
      <Button label={t('status.signOut')} variant="ghost" fullWidth={false} leftIcon="logout" onPress={() => signOutWithCleanup()} />
    </View>
  );

  if (view.kind === 'error') {
    return (
      <Screen>
        <ErrorState
          title={view.error.title}
          message={view.error.message}
          retryLabel={t('status.retry')}
          onRetry={bootstrap}
        />
        {signOutLink}
      </Screen>
    );
  }

  if (view.kind === 'stale') {
    const pairId = view.pairId;
    return (
      <Screen scroll>
        <View className="flex-1 justify-center pt-16">
          <Text variant="display" className="mb-2">{t('status.stale.title')}</Text>
          <Text variant="body" tone="secondary" className="mb-6">
            {t('status.stale.body', { days: view.days })}
          </Text>
          <Button label={t('status.stale.findNew')} size="lg" loading={saving} onPress={acceptRematch} />
          <View className="mt-3">
            <Button
              label={unread > 0 ? t('status.stale.keepUnread', { count: unread }) : t('status.stale.keep')}
              accessibilityHint={t('status.stale.keepHint')}
              variant="secondary"
              disabled={saving}
              onPress={() => router.replace({ pathname: '/(app)/chat', params: { pairId } })}
            />
          </View>
          {signOutLink}
        </View>
      </Screen>
    );
  }

  if (view.kind === 'needGradYear') {
    return (
      <Screen scroll>
        <View className="flex-1 justify-center pt-16">
          <Text variant="display" className="mb-2">{t('status.gradYear.title')}</Text>
          <Text variant="body" tone="secondary" className="mb-6">{t('status.gradYear.body')}</Text>
          <View
            className="flex-row flex-wrap mb-2"
            style={{ gap: 8 }}
            accessibilityRole="radiogroup"
            accessibilityLabel={t('status.gradYear.groupLabel')}
          >
            {YEAR_OPTIONS.map((year) => (
              <Chip
                key={year}
                label={String(year)}
                selected={selectedYear === year}
                onPress={() => {
                  setSelectedYear(year);
                  setYearError('');
                }}
              />
            ))}
          </View>
          {yearError ? (
            <Text
              variant="footnote"
              tone="danger"
              accessibilityRole="alert"
              accessibilityLiveRegion="assertive"
              className="mb-2"
            >
              {yearError}
            </Text>
          ) : null}
          <View className="mt-6">
            <Button label={t('status.gradYear.submit')} size="lg" loading={saving} onPress={submitGradYear} />
          </View>
          {signOutLink}
        </View>
      </Screen>
    );
  }

  return (
    <Screen>
      <View
        className="flex-1 items-center justify-center"
        style={{ gap: 16 }}
        accessible
        accessibilityLabel={view.label}
        accessibilityLiveRegion="polite"
      >
        <ActivityIndicator size="large" color={colors.accent} />
        <Text variant="footnote" tone="secondary">{view.label}</Text>
      </View>
    </Screen>
  );
}
