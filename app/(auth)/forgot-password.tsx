import React, { useState } from 'react';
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
import { useRouter } from 'expo-router';
import { supabase } from '@/lib/supabase';
import { getResetRedirectUrl } from '@/lib/passwordReset';

export default function ForgotPasswordScreen() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [sent, setSent] = useState(false);

  async function handleSubmit() {
    const value = email.trim().toLowerCase();
    if (!value) return setError('Email is required');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) || !value.endsWith('.edu')) {
      return setError('Please use your .edu email address');
    }
    setError('');
    setLoading(true);
    try {
      // Result is intentionally ignored (other than rate limiting) so we never
      // reveal whether an address is registered.
      const { error: err } = await supabase.auth.resetPasswordForEmail(value, {
        redirectTo: getResetRedirectUrl(),
      });
      if (err && (err.status === 429 || /rate limit/i.test(err.message))) {
        setError('Too many requests. Please wait a few minutes and try again.');
        return;
      }
      setSent(true);
    } catch {
      setSent(true);
    } finally {
      setLoading(false);
    }
  }

  return (
    <SafeAreaView className="flex-1 bg-penn-bg">
      <KeyboardAvoidingView
        className="flex-1"
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <View className="flex-1 px-6 pt-4 pb-10 justify-between">
          <View>
            <TouchableOpacity
              onPress={() => router.back()}
              className="mb-10"
              hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}
            >
              <Text className="text-penn-accent text-base">← Back</Text>
            </TouchableOpacity>

            <Text className="text-penn-text text-3xl font-bold mb-2">Reset password</Text>

            {sent ? (
              <Text className="text-penn-muted text-base">
                If an account exists for that email, we've sent a link to reset your
                password. Check your inbox (and spam folder).
              </Text>
            ) : (
              <>
                <Text className="text-penn-muted text-base mb-10">
                  Enter your .edu email and we'll send you a reset link.
                </Text>
                <Text className="text-penn-muted text-xs uppercase tracking-wider mb-2">
                  Email
                </Text>
                <TextInput
                  className={`bg-penn-surface rounded-xl px-4 py-4 text-penn-text text-base border ${
                    error ? 'border-red-600' : 'border-penn-border'
                  }`}
                  placeholder="you@university.edu"
                  placeholderTextColor="#6b6880"
                  value={email}
                  onChangeText={(t) => {
                    setEmail(t);
                    if (error) setError('');
                  }}
                  keyboardType="email-address"
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="email"
                />
                {error ? <Text className="text-red-400 text-xs mt-1">{error}</Text> : null}
              </>
            )}
          </View>

          <View>
            {sent ? (
              <TouchableOpacity
                className="rounded-2xl py-4 items-center bg-penn-accent"
                onPress={() => router.replace('/(auth)/login')}
              >
                <Text className="text-white font-semibold text-base">Back to sign in</Text>
              </TouchableOpacity>
            ) : (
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
                  <Text className="text-white font-semibold text-base">Send reset link</Text>
                )}
              </TouchableOpacity>
            )}
          </View>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
