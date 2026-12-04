import { useEffect, useRef } from 'react';
import { useRouter, useSegments } from 'expo-router';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';

export const onboardingKey = (userId: string) => `@pennpal:onboarding_completed:${userId}`;

/**
 * Redirects to /onboarding once for users who have not completed it.
 * Checks the local flag first (no network), then users.onboarding_completed.
 * Fails open: any error (e.g. migration 012 not applied) never blocks the app.
 */
export function useOnboardingGate() {
  const { userId, isBanned } = useAuth();
  const router = useRouter();
  const segments: string[] = useSegments();
  const checked = useRef<string | null>(null);
  const screen = segments[0] === '(app)' ? segments[1] : undefined;
  // Only gate the main entry screens, not settings/policy/banned.
  const gated = screen === 'status' || screen === 'waiting' || screen === 'chat';

  useEffect(() => {
    if (!userId || isBanned || !gated || checked.current === userId) return;
    checked.current = userId;
    (async () => {
      try {
        if ((await AsyncStorage.getItem(onboardingKey(userId))) === '1') return;
        const { data, error } = await supabase
          .from('users')
          .select('onboarding_completed')
          .eq('id', userId)
          .maybeSingle();
        if (error || !data) return; // missing row/column: status screen handles recovery
        if (data.onboarding_completed) {
          await AsyncStorage.setItem(onboardingKey(userId), '1');
          return;
        }
        router.replace('/(app)/onboarding');
      } catch {
        /* fail open */
      }
    })();
  }, [userId, isBanned, gated, router]);
}
