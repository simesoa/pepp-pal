/**
 * Push notification helpers (native only; every function no-ops on web).
 * expo-notifications is required lazily so the web bundle never touches it.
 */
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '@/lib/supabase';

type NotificationsModule = typeof import('expo-notifications');

const TOKEN_KEY = 'pennpal.pushToken';
const PROMPTED_KEY = 'pennpal.pushPrompted';

/**
 * Where a notification tap goes. The push payload carries only a generic `type`
 * (never message text, names or ids) so routing is decided on the device.
 * Unknown / missing types fall back to the chat (status router handles users
 * without a pair).
 */
export function routeForNotificationType(type: unknown): string {
  switch (type) {
    case 'graduation': return '/(app)/graduation';
    case 'support': return '/(app)/my-support';
    default: return '/chat';
  }
}

export const isPushSupported = Platform.OS === 'ios' || Platform.OS === 'android';

function mod(): NotificationsModule | null {
  if (!isPushSupported) return null;
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  return require('expo-notifications') as NotificationsModule;
}

/** Call once at startup: foreground behaviour + Android channel. */
export async function configureNotifications(): Promise<void> {
  const N = mod();
  if (!N) return;
  // The user is already looking at the app; don't pop a banner.
  N.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowBanner: false,
      shouldShowList: false,
      shouldPlaySound: false,
      shouldSetBadge: false,
    }),
  });
  if (Platform.OS === 'android') {
    await N.setNotificationChannelAsync('messages', {
      name: 'Messages',
      importance: N.AndroidImportance.HIGH,
      vibrationPattern: [0, 250, 250, 250],
    });
  }
}

export async function getPermissionStatus(): Promise<'granted' | 'denied' | 'undetermined'> {
  const N = mod();
  if (!N) return 'denied';
  const { status } = await N.getPermissionsAsync();
  return status;
}

export async function hasBeenPrompted(): Promise<boolean> {
  return (await AsyncStorage.getItem(PROMPTED_KEY)) === '1';
}

/**
 * Ask for permission (once; the OS won't re-prompt after a denial) and, if
 * granted, register this device's Expo push token for the signed-in user.
 * Returns true if a token is registered.
 */
export async function requestAndRegister(): Promise<boolean> {
  const N = mod();
  if (!N) return false;
  try {
    let { status } = await N.getPermissionsAsync();
    if (status !== 'granted') {
      if (status === 'denied' && (await hasBeenPrompted())) return false;
      await AsyncStorage.setItem(PROMPTED_KEY, '1');
      status = (await N.requestPermissionsAsync()).status;
    }
    if (status !== 'granted') return false;
    return await registerToken();
  } catch (e) {
    console.warn('[push] registration failed', e);
    return false;
  }
}

/** Register the token only if permission is already granted (no prompt). */
export async function registerIfGranted(): Promise<boolean> {
  const N = mod();
  if (!N) return false;
  try {
    const { status } = await N.getPermissionsAsync();
    return status === 'granted' ? await registerToken() : false;
  } catch (e) {
    console.warn('[push] registration failed', e);
    return false;
  }
}

async function registerToken(): Promise<boolean> {
  const N = mod();
  if (!N) return false;
  const projectId: string | undefined = Constants.expoConfig?.extra?.eas?.projectId;
  if (!projectId || projectId.startsWith('YOUR_')) {
    console.warn('[push] EAS projectId not configured; skipping token registration');
    return false;
  }
  const { data: token } = await N.getExpoPushTokenAsync({ projectId });
  const { error } = await supabase.rpc('register_push_token', {
    p_token: token,
    p_platform: Platform.OS,
  });
  if (error) {
    console.warn('[push] register_push_token failed', error.message);
    return false;
  }
  await AsyncStorage.setItem(TOKEN_KEY, token);
  return true;
}

/** Remove this device's token. Safe to call after sign-out. */
export async function unregisterToken(): Promise<void> {
  if (!isPushSupported) return;
  try {
    const token = await AsyncStorage.getItem(TOKEN_KEY);
    if (!token) return;
    await supabase.rpc('unregister_push_token', { p_token: token });
    await AsyncStorage.removeItem(TOKEN_KEY);
  } catch (e) {
    console.warn('[push] unregister failed', e);
  }
}

/** Foreground heartbeat so we don't push while the user is in the app. */
export async function touchPresence(): Promise<void> {
  if (!isPushSupported) return;
  await supabase.rpc('touch_push_presence');
}

export interface PushPrefs {
  enabled: boolean;
  quiet_start_hour: number | null;
  quiet_end_hour: number | null;
}

export async function getPushPrefs(): Promise<PushPrefs | null> {
  const { data, error } = await supabase.rpc('get_push_prefs');
  if (error) {
    console.warn('[push] get_push_prefs failed', error.message);
    return null;
  }
  const row = Array.isArray(data) ? data[0] : data;
  return (row as PushPrefs) ?? null;
}

export async function savePushPrefs(prefs: PushPrefs): Promise<boolean> {
  const { error } = await supabase.rpc('set_push_prefs', {
    p_enabled: prefs.enabled,
    p_quiet_start: prefs.quiet_start_hour,
    p_quiet_end: prefs.quiet_end_hour,
    // JS offset is minutes *behind* UTC; the server wants minutes ahead.
    p_tz_offset_minutes: -new Date().getTimezoneOffset(),
  });
  if (error) console.warn('[push] set_push_prefs failed', error.message);
  return !error;
}

/**
 * Sign out, removing this device's push token FIRST. unregister_push_token()
 * only deletes tokens owned by auth.uid(), so it must run while still signed in.
 */
export async function signOutWithCleanup(): Promise<void> {
  await unregisterToken();
  await supabase.auth.signOut();
}
