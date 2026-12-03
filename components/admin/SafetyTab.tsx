/** Admin "Safety" tab: crisis-flagged messages awaiting review. */
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, TouchableOpacity, FlatList, ActivityIndicator, Alert } from 'react-native';
import { supabase } from '@/lib/supabase';
import type { SafetyFlag } from '@/lib/moderation';

export function SafetyTab({ onCount }: { onCount?: (openCount: number) => void }) {
  const [flags, setFlags] = useState<SafetyFlag[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAll, setShowAll] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const { data, error } = await supabase.rpc('admin_get_safety_flags', {
      p_status: showAll ? null : 'open',
    });
    if (error) Alert.alert('Error', error.message);
    else {
      const rows = (data ?? []) as SafetyFlag[];
      setFlags(rows);
      if (!showAll) onCount?.(rows.length);
    }
    setLoading(false);
  }, [showAll, onCount]);

  useEffect(() => { load(); }, [load]);

  async function setStatus(id: string, status: SafetyFlag['status']) {
    const { error } = await supabase.rpc('admin_update_safety_flag', { p_flag_id: id, p_status: status });
    if (error) Alert.alert('Error', error.message);
    else load();
  }

  return (
    <View className="flex-1">
      <View className="flex-row px-5 pb-2 gap-x-2">
        {[false, true].map((all) => (
          <TouchableOpacity
            key={String(all)}
            onPress={() => setShowAll(all)}
            className={`rounded-full px-3 py-1 ${showAll === all ? 'bg-penn-border' : ''}`}
          >
            <Text className={`text-xs ${showAll === all ? 'text-penn-text' : 'text-penn-muted'}`}>
              {all ? 'All' : 'Open only'}
            </Text>
          </TouchableOpacity>
        ))}
      </View>
      {loading ? (
        <View className="flex-1 items-center justify-center"><ActivityIndicator color="#7c6af7" /></View>
      ) : (
        <FlatList
          data={flags}
          keyExtractor={(f) => f.id}
          contentContainerStyle={{ padding: 20, paddingTop: 8 }}
          ListEmptyComponent={
            <View className="items-center py-16">
              <Text className="text-penn-muted text-[15px]">No safety flags</Text>
            </View>
          }
          renderItem={({ item }) => (
            <View className="bg-penn-surface rounded-2xl p-4 mb-3">
              <View className="flex-row justify-between mb-1">
                <Text className={`text-xs font-semibold uppercase tracking-wider ${
                  item.status === 'open' ? 'text-orange-400' : 'text-penn-muted'}`}>
                  {item.status}
                </Text>
                <Text className="text-penn-muted text-xs">
                  {new Date(item.created_at).toLocaleString([], {
                    month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}
                </Text>
              </View>
              <Text className="text-penn-text text-[14px] leading-5 mb-2">{item.excerpt}</Text>
              <Text className="text-penn-muted text-[11px] font-mono mb-2">
                pair {item.pair_id ? `${item.pair_id.slice(0, 8)}…` : '(deleted)'}
              </Text>
              {item.status === 'open' ? (
                <View className="flex-row gap-x-2">
                  <TouchableOpacity
                    className="flex-1 rounded-lg py-2 items-center bg-green-900/40 border border-green-800"
                    onPress={() => setStatus(item.id, 'handled')}
                  >
                    <Text className="text-green-400 text-xs font-semibold">Mark handled</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    className="flex-1 rounded-lg py-2 items-center bg-penn-card border border-penn-border"
                    onPress={() => setStatus(item.id, 'dismissed')}
                  >
                    <Text className="text-penn-muted text-xs font-semibold">Dismiss</Text>
                  </TouchableOpacity>
                </View>
              ) : (
                <TouchableOpacity onPress={() => setStatus(item.id, 'open')}>
                  <Text className="text-penn-accent text-xs">Reopen</Text>
                </TouchableOpacity>
              )}
            </View>
          )}
        />
      )}
    </View>
  );
}
