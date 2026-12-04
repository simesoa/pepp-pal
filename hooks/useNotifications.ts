import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { router } from 'expo-router';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import {
  configureNotifications,
  isPushSupported,
  registerIfGranted,
  routeForNotificationType,
  requestAndRegister,
  touchPresence,
  unregisterToken,
} from '@/lib/notifications';

/**
 * Mount once inside the (app) layout. Native only; no-op on web.
 *  - Registers the push token after login. The permission prompt is deferred
 *    until the user is matched (has a pair), not shown on first launch.
 *  - Heartbeats presence while foregrounded.
 *  - Deep-links notification taps by generic payload type (chat by default; graduation, support).
 *  - Removes the token on sign-out.
 */
export function useNotifications() {
  const { userId } = useAuth();
  const registered = useRef(false);

  // Startup config + tap handling
  useEffect(() => {
    if (!isPushSupported) return;
    configureNotifications().catch(() => {});
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const N = require('expo-notifications') as typeof import('expo-notifications');
    const open = (r?: import('expo-notifications').NotificationResponse | null) =>
      router.push(routeForNotificationType(r?.notification?.request?.content?.data?.type) as never);
    N.getLastNotificationResponseAsync()
      .then((r) => { if (r) open(r); })
      .catch(() => {});
    const sub = N.addNotificationResponseReceivedListener(open);
    return () => sub.remove();
  }, []);

  // Registration + presence for the signed-in user
  useEffect(() => {
    if (!isPushSupported || !userId) return;
    let cancelled = false;
    registered.current = false;

    async function setup() {
      // Refresh an already-granted token silently.
      if (await registerIfGranted()) registered.current = true;
      // Otherwise prompt only once the user has a match.
      const { data } = await supabase
        .from('users')
        .select('pair_id')
        .eq('id', userId)
        .maybeSingle();
      if (cancelled || registered.current || !data?.pair_id) return;
      registered.current = await requestAndRegister();
    }
    setup().catch(() => {});

    touchPresence().catch(() => {});
    const interval = setInterval(() => {
      if (AppState.currentState === 'active') touchPresence().catch(() => {});
    }, 60_000);
    const appSub = AppState.addEventListener('change', (s) => {
      if (s === 'active') touchPresence().catch(() => {});
    });
    return () => {
      cancelled = true;
      clearInterval(interval);
      appSub.remove();
    };
  }, [userId]);

  // Token cleanup on sign-out (covers settings, status, waiting, banned)
  useEffect(() => {
    if (!isPushSupported) return;
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'SIGNED_OUT') unregisterToken();
    });
    return () => data.subscription.unsubscribe();
  }, []);
}
