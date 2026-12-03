/** Admin moderation buttons (warn / mute / close / delete conversation). */
import React from 'react';
import { View, Text, TouchableOpacity, Alert } from 'react-native';
import { supabase } from '@/lib/supabase';

type Action = { label: string; run: () => Promise<{ message: string } | null> };

async function call(fn: string, args: Record<string, unknown>): Promise<{ message: string } | null> {
  const { error } = await supabase.rpc(fn, args);
  return error ? { message: error.message } : null;
}

function confirm(title: string, body: string, onOk: () => void) {
  Alert.alert(title, body, [
    { text: 'Cancel', style: 'cancel' },
    { text: 'Confirm', style: 'destructive', onPress: onOk },
  ]);
}

const DEFAULT_WARNING =
  'A report was filed about your recent conversation. Please keep messages respectful and follow the community guidelines. Further violations may lead to a suspension.';

export function ModerationActions({
  userId,
  pairId,
  onDone,
}: {
  userId: string | null;
  pairId: string | null;
  onDone?: () => void;
}) {
  const actions: (Action & { show: boolean; danger?: boolean })[] = [
    { show: !!userId, label: 'Warn user', run: () => call('admin_warn_user', { p_user_id: userId, p_message: DEFAULT_WARNING }) },
    { show: !!userId, label: 'Mute 24h', run: () => call('admin_mute_user', { p_user_id: userId, p_hours: 24 }) },
    { show: !!userId, label: 'Mute 7 days', run: () => call('admin_mute_user', { p_user_id: userId, p_hours: 168 }) },
    { show: !!userId, label: 'Unmute', run: () => call('admin_mute_user', { p_user_id: userId, p_hours: 0 }) },
    { show: !!pairId, label: 'Close conversation', danger: true, run: () => call('admin_close_pair', { p_pair_id: pairId }) },
    { show: !!pairId, label: 'Delete conversation', danger: true, run: () => call('admin_delete_pair', { p_pair_id: pairId }) },
  ];

  function exec(a: Action) {
    confirm(a.label, `Apply "${a.label}"? This is recorded in the audit log.`, async () => {
      const err = await a.run();
      Alert.alert(err ? 'Error' : 'Done', err ? err.message : `${a.label} applied.`);
      if (!err) onDone?.();
    });
  }

  const visible = actions.filter((a) => a.show);
  if (visible.length === 0) return null;

  return (
    <View className="mb-4">
      <Text className="text-penn-muted text-xs uppercase tracking-wider mb-2">Actions</Text>
      <View className="flex-row flex-wrap gap-2">
        {visible.map((a) => (
          <TouchableOpacity
            key={a.label}
            onPress={() => exec(a)}
            className={`rounded-lg px-3 py-2 border ${
              a.danger ? 'bg-red-900/40 border-red-900' : 'bg-penn-surface border-penn-border'}`}
          >
            <Text className={`text-xs font-semibold ${a.danger ? 'text-red-400' : 'text-penn-text'}`}>
              {a.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}
