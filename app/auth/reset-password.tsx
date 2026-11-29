/**
 * Password recovery screen. Reached from the reset email link.
 *  - Web: supabase-js (detectSessionInUrl) consumes the URL and fires PASSWORD_RECOVERY.
 *  - Native: deep link pennpal://auth/reset-password#access_token=...&refresh_token=...
 *    (or ?code=... for PKCE) is parsed here and exchanged for a session.
 */
import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  SafeAreaView,
  KeyboardAvoidingView,
  Platform,
  ActivityIndicator,
} from 'react-native';
import * as Linking from 'expo-linking';
import { useRouter } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { validateNewPassword } from '@/lib/passwordReset';

function parseParams(url: string): Record<string, string> {
  const out: Record<string, string> = {};
  const parts = [url.split('#')[1], url.split('#')[0].split('?')[1]];
  for (const part of parts) {
    if (!part) continue;
    new URLSearchParams(part).forEach((v, k) => { out[k] = v; });
  }
  return out;
}

export default function ResetPasswordScreen() {
  const router = useRouter();
  const url = Linking.useURL();
  const [ready, setReady] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    let done = false;
    const markReady = () => {
      done = true;
      setReady(true);
    };

    const { data: { subscription } } = supabase.auth.onAuthStateChange((event) => {
      if (event === 'PASSWORD_RECOVERY') markReady();
    });

    (async () => {
      if (Platform.OS !== 'web' && url) {
        const p = parseParams(url);
        if (p.access_token && p.refresh_token) {
          const { error: e } = await supabase.auth.setSession({
            access_token: p.access_token,
            refresh_token: p.refresh_token,
          });
          if (!e) return markReady();
        } else if (p.code) {
          const { error: e } = await supabase.auth.exchangeCodeForSession(p.code);
          if (!e) return markReady();
        }
      }
    })();

    // Fallback: if no recovery event arrives, the link is invalid or expired.
    const timeout = setTimeout(() => {
      if (!done) setInvalid(true);
    }, 4000);

    return () => {
      clearTimeout(timeout);
      subscription.unsubscribe();
    };
  }, [url]);

  async function handleSubmit() {
    const msg = validateNewPassword(password, confirm);
    if (msg) return setError(msg);
    setError('');
    setLoading(true);
    const { error: e } = await supabase.auth.updateUser({ password });
    setLoading(false);
    if (e) return setError(e.message);
    router.replace('/(app)/status');
  }

  if (!ready) {
    return (
      <View className="flex-1 bg-penn-bg items-center justify-center px-8">
        {invalid ? (
          <>
            <Text className="text-penn-text text-lg text-center mb-6">
              This reset link is invalid or has expired.
            </Text>
            <TouchableOpacity
              className="rounded-2xl py-4 px-8 bg-penn-accent"
              onPress={() => router.replace('/(auth)/forgot-password')}
            >
              <Text className="text-white font-semibold text-base">Request a new link</Text>
            </TouchableOpacity>
          </>
        ) : (
          <ActivityIndicator size="large" color="#7c6af7" />
        )}
      </View>
    );
  }

  const inputClass = `bg-penn-surface rounded-xl px-4 py-4 text-penn-text text-base border ${
    error ? 'border-red-600' : 'border-penn-border'
  }`;

  return (
    <SafeAreaView className="flex-1 bg-penn-bg">
      <KeyboardAvoidingView
        className="flex-1"
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View className="flex-1 px-6 pt-10 pb-10 justify-between">
          <View>
            <Text className="text-penn-text text-3xl font-bold mb-2">Set a new password</Text>
            <Text className="text-penn-muted text-base mb-10">
              Choose a password with at least 8 characters.
            </Text>

            <Text className="text-penn-muted text-xs uppercase tracking-wider mb-2">
              New password
            </Text>
            <TextInput
              className={`${inputClass} mb-5`}
              placeholder="New password"
              placeholderTextColor="#6b6880"
              value={password}
              onChangeText={(t) => {
                setPassword(t);
                if (error) setError('');
              }}
              secureTextEntry
              autoComplete="new-password"
            />
            <Text className="text-penn-muted text-xs uppercase tracking-wider mb-2">
              Confirm password
            </Text>
            <TextInput
              className={inputClass}
              placeholder="Confirm password"
              placeholderTextColor="#6b6880"
              value={confirm}
              onChangeText={(t) => {
                setConfirm(t);
                if (error) setError('');
              }}
              secureTextEntry
              autoComplete="new-password"
            />
            {error ? <Text className="text-red-400 text-xs mt-1">{error}</Text> : null}
          </View>

          <TouchableOpacity
            className={`rounded-2xl py-4 items-center ${
              loading ? 'bg-penn-accent-muted' : 'bg-penn-accent'
            }`}
            onPress={handleSubmit}
            disabled={loading}
            activeOpacity={0.85}
          >
            {loading ? (
              <ActivityIndicator color="#fff" />
            ) : (
              <Text className="text-white font-semibold text-base">Update password</Text>
            )}
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
